// Debrief: explain a finished run by walking back from each bad outcome to
// the decision that caused it. Pure and rule-based, using only what the engine
// already records (documents, ledger, weekly KPIs).
//
// Rules:
// 1. Late or lost customer order -> part ran out -> PO late / stuck on the dock / ordered too late
// 2. Invoice paid without a clean 3-way match -> overpayment
// 3. Late fee -> invoice went past due (no receipt, blocked, or just not paid)
// 4. High inventory -> oversized purchase orders
// 5. PO without a requisition (maverick buying)

import type { PurchaseOrder, SalesOrder, SimState, VendorInvoice } from './types';
import type { FlowStepKind } from './docFlow';
import { startWeek } from './docFlow';
import { getMaterial, getVendor, round2 } from './state';

/** The habit that would have prevented a problem. The UI turns these into advice. */
export type FixKind =
  | 'order-earlier'
  | 'reliable-vendor'
  | 'react-to-late'
  | 'post-receipts'
  | 'dispute-invoices'
  | 'pay-on-time'
  | 'smaller-orders'
  | 'use-requisitions'
  // Production (Module 5)
  | 'add-capacity'
  | 'plan-production'
  | 'plan-for-scrap';

/** KPIs a chain can explain. Names match the content's KPI targets. */
export type DebriefKpi =
  | 'otif'
  | 'fillRate'
  | 'lostOrders'
  | 'invoicesPaidUnmatched'
  | 'invoicesPastDue'
  | 'posWithoutRequisition'
  | 'avgInventoryValue';

export type ChainLink = {
  /** outcome = what went wrong, cause = why, decision = the choice behind it. */
  role: 'outcome' | 'cause' | 'decision';
  text: string;
  week?: number;
  ref?: string;
};

export type CauseChain = {
  id: string;
  kpis: DebriefKpi[];
  title: string;
  /** Ordered from the outcome back to the decision. */
  links: ChainLink[];
  fix: FixKind;
  /** Earliest week a replay could change the outcome. */
  retryWeek: number;
  /** The purchase order whose document flow shows the problem. */
  poId?: string;
  /** Steps of that flow to highlight. */
  focus?: FlowStepKind[];
  /** How many outcomes share this cause (e.g. 3 late orders). */
  count: number;
};

export type ExplainOptions = {
  /** First week of the run. Defaults to the first recorded KPI week. */
  startWeek?: number;
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export function explainRun(state: SimState, options: ExplainOptions = {}): CauseChain[] {
  const ctx = makeContext(state, options);
  return [
    ...lateOrderChains(ctx),
    ...unmatchedPaymentChains(ctx),
    ...lateFeeChains(ctx),
    ...inventoryChains(ctx),
    ...maverickChains(ctx),
  ];
}

type Ctx = {
  s: SimState;
  start: number;
  /** Last week that has closed. */
  end: number;
  part: (id: string) => string;
  vendor: (id: string) => string;
  customer: (id: string) => string;
  clampWeek: (w: number) => number;
};

function makeContext(s: SimState, options: ExplainOptions): Ctx {
  const start = options.startWeek ?? startWeek(s);
  const end = s.kpiHistory.at(-1)?.week ?? start;
  return {
    s,
    start,
    end,
    part: (id) => getMaterial(s, id).name.toLowerCase(),
    vendor: (id) => getVendor(s, id).name,
    customer: (id) => s.master.customers.find((c) => c.id === id)?.name ?? 'A customer',
    clampWeek: (w) => Math.min(Math.max(w, start), end),
  };
}

// ---------- Rule 1: late and lost customer orders ----------

type Root = Omit<CauseChain, 'id' | 'kpis' | 'title' | 'count' | 'links'> & { key: string; links: ChainLink[] };

function lateOrderChains(ctx: Ctx): CauseChain[] {
  const { s, start, end } = ctx;
  const missed = s.docs.salesOrders.filter(
    (o) =>
      o.requestedWeek >= start &&
      o.requestedWeek <= end &&
      !(o.status === 'shipped' && (o.shippedWeek ?? Infinity) <= o.requestedWeek),
  );

  const groups = new Map<string, { root: Root; orders: SalesOrder[] }>();
  for (const order of missed) {
    const root = rootCauseForOrder(ctx, order);
    const g = groups.get(root.key);
    if (g) g.orders.push(order);
    else groups.set(root.key, { root, orders: [order] });
  }

  return [...groups.values()].map(({ root, orders }) => {
    const first = orders[0];
    const qty = first.lines.reduce((t, l) => t + l.qty, 0);
    const lost = orders.filter((o) => o.status === 'cancelled').length;
    const outcome =
      first.status === 'cancelled'
        ? `${ctx.customer(first.customerId)} cancelled ${first.id} (${qty} bikes, due week ${first.requestedWeek}).`
        : first.status === 'shipped'
          ? `${ctx.customer(first.customerId)}'s ${first.id} (${qty} bikes) was due week ${first.requestedWeek} but shipped week ${first.shippedWeek}.`
          : `${ctx.customer(first.customerId)}'s ${first.id} (${qty} bikes) was due week ${first.requestedWeek} and has not shipped.`;
    const more = orders.length > 1 ? ` ${plural(orders.length - 1, 'more order')} missed for the same reason.` : '';
    const { key: _key, links, ...rest } = root;
    return {
      ...rest,
      id: `late:${root.key}`,
      kpis: lost ? ['otif', 'fillRate', 'lostOrders'] : ['otif', 'fillRate'],
      title:
        orders.length > 1
          ? `${orders.length} customer orders missed${lost ? `, ${lost} lost` : ''}`
          : `A customer order ${first.status === 'cancelled' ? 'was lost' : 'shipped late'}`,
      count: orders.length,
      links: [{ role: 'outcome', text: outcome + more, week: first.requestedWeek, ref: first.id }, ...links],
    };
  });
}

function rootCauseForOrder(ctx: Ctx, order: SalesOrder): Root {
  const { s } = ctx;
  const W = order.requestedWeek;
  const kpi = s.kpiHistory.find((k) => k.week === W);
  const short = kpi?.shortParts ?? [];

  if (!short.length && kpi?.production) return productionCause(ctx, order, kpi.production);

  if (!short.length) {
    return {
      key: 'no-bikes',
      fix: 'order-earlier',
      retryWeek: ctx.clampWeek(W - 1),
      links: [
        { role: 'cause', text: `There were not enough finished bikes in week ${W}, and other orders due that week took them first.`, week: W },
        { role: 'decision', text: 'Keep more parts on hand or on order, so the shop can build ahead of customer orders.' },
      ],
    };
  }

  const materialId = short[0];
  const name = ctx.part(materialId);
  const shortLink: ChainLink = {
    role: 'cause',
    text: `Assembly ran out of ${name}s in week ${W}, so bikes could not be built.`,
    week: W,
  };
  const pos = s.docs.pos.filter((p) => p.status !== 'cancelled' && p.lines.some((l) => l.materialId === materialId));
  const shipmentOf = (po: PurchaseOrder) => s.docs.shipments.find((x) => x.poId === po.id);
  const receiptOf = (po: PurchaseOrder) => s.docs.receipts.find((x) => x.poId === po.id);

  // a) Parts reached the dock in time, but no goods receipt was posted.
  for (const po of pos) {
    const shp = shipmentOf(po);
    const gr = receiptOf(po);
    if (shp && shp.week <= W && (!gr || gr.week > W)) {
      return {
        key: `dock:${po.id}`,
        fix: 'post-receipts',
        retryWeek: ctx.clampWeek(shp.week),
        poId: po.id,
        focus: ['shipment', 'receipt'],
        links: [
          shortLink,
          {
            role: 'cause',
            text: `${po.id}'s ${name}s were sitting on the receiving dock since week ${shp.week}. Parts on the dock cannot be used.`,
            week: shp.week,
            ref: shp.id,
          },
          {
            role: 'decision',
            text: gr
              ? `The goods receipt was not posted until week ${gr.week}. Post it the week the delivery arrives.`
              : 'No goods receipt was ever posted. Post it the week the delivery arrives.',
            week: shp.week,
          },
        ],
      };
    }
  }

  // b) The vendor promised the parts in time but delivered late.
  for (const po of pos) {
    const shp = shipmentOf(po);
    const arrived = shp?.week ?? Infinity;
    if (po.dueWeek <= W && arrived > W) {
      const v = getVendor(s, po.vendorId);
      const arrivalText = shp ? `arrived in week ${shp.week}` : `still had not arrived by week ${ctx.end}`;
      const before = po.week < ctx.start;
      return {
        key: `vendor-late:${po.id}`,
        fix: before ? 'react-to-late' : 'reliable-vendor',
        retryWeek: ctx.clampWeek(before ? po.dueWeek : po.week),
        poId: po.id,
        focus: ['po', 'shipment'],
        links: [
          shortLink,
          {
            role: 'cause',
            text: `${po.id} from ${v.name} was promised for week ${po.dueWeek} but ${arrivalText}.`,
            week: po.dueWeek,
            ref: po.id,
          },
          before
            ? {
                role: 'decision',
                text: `${po.id} was placed before you took over. Once it ran late, you could have expedited it or ordered a backup from a faster vendor.`,
                week: po.dueWeek,
              }
            : {
                role: 'decision',
                text: `You chose ${v.name} (on time about ${Math.round(v.onTimeRate * 100)}% of the time) for ${po.id} in week ${po.week}, with no time to spare.`,
                week: po.week,
              },
        ],
      };
    }
  }

  // c) The parts were ordered, but too late to arrive in time.
  const fastest = Math.min(
    ...s.master.vendors.filter((v) => v.prices[materialId] !== undefined).map((v) => v.leadTimeWeeks),
  );
  const tooLate = pos
    .filter((po) => po.week >= ctx.start && po.dueWeek > W)
    .sort((a, b) => a.week - b.week)[0];
  const orderBy = W - fastest;
  if (tooLate) {
    return {
      key: `too-late:${materialId}`,
      fix: 'order-earlier',
      retryWeek: ctx.clampWeek(orderBy),
      poId: tooLate.id,
      focus: ['requisition', 'po'],
      links: [
        shortLink,
        {
          role: 'cause',
          text: `The next ${name}s were on ${tooLate.id}, promised for week ${tooLate.dueWeek}. That is after the order was due.`,
          week: tooLate.week,
          ref: tooLate.id,
        },
        {
          role: 'decision',
          text:
            orderBy >= ctx.start
              ? `You sent ${tooLate.id} in week ${tooLate.week}. With a ${fastest}-week lead time, ${name}s needed in week ${W} had to be ordered by week ${orderBy}.`
              : `You sent ${tooLate.id} in week ${tooLate.week}. Even the fastest vendor needs ${plural(fastest, 'week')}, so this gap needed ordering on day one.`,
          week: tooLate.week,
        },
      ],
    };
  }

  // d) Not enough was ordered at all.
  return {
    key: `none:${materialId}`,
    fix: 'order-earlier',
    retryWeek: ctx.clampWeek(orderBy),
    links: [
      shortLink,
      {
        role: 'decision',
        text: `No purchase order brought enough ${name}s in time. With a ${fastest}-week lead time, they had to be ordered by week ${Math.max(orderBy, ctx.start)}.`,
        week: ctx.clampWeek(orderBy),
      },
    ],
  };
}

/** Shop-floor reasons a customer order missed when parts were not the problem (production orders only). */
function productionCause(ctx: Ctx, order: SalesOrder, p: NonNullable<SimState['kpiHistory'][number]['production']>): Root {
  const { s } = ctx;
  const W = order.requestedWeek;
  const name = ctx.part(order.lines[0].materialId);
  const due = s.docs.productionOrders.filter((po) => po.dueWeek <= W && po.status !== 'cancelled');

  if (p.behind > 0 && p.started >= p.capacity) {
    return {
      key: `capacity:${W}`,
      fix: 'add-capacity',
      retryWeek: ctx.clampWeek(W - 2),
      links: [
        { role: 'cause', text: `The shop was full in week ${W}: it started ${p.started} units, all of its capacity, and was still ${p.behind} behind.`, week: W },
        {
          role: 'decision',
          text: 'Demand above capacity has to be covered before the busy week: build ahead in quieter weeks by giving orders an earlier start, or plan overtime.',
          week: ctx.clampWeek(W - 2),
        },
      ],
    };
  }

  const unreleased = due.filter((po) => po.status === 'created');
  if (unreleased.length) {
    const po = unreleased[0];
    return {
      key: `unreleased:${po.id}`,
      fix: 'plan-production',
      retryWeek: ctx.clampWeek(po.startWeek),
      links: [
        { role: 'cause', text: `${po.id} for ${po.qty} ${name}s was due in week ${po.dueWeek} but was never released, so the shop could not work on it.`, week: po.dueWeek, ref: po.id },
        { role: 'decision', text: 'A created order is only a plan. Release it by its start week so it reaches the shop floor.', week: po.startWeek },
      ],
    };
  }

  const scrapped = due.filter((po) => po.qtyScrap > 0);
  const scrap = scrapped.reduce((t, po) => t + po.qtyScrap, 0);
  if (scrap > 0 && due.every((po) => po.status === 'completed')) {
    return {
      key: `scrap:${W}`,
      fix: 'plan-for-scrap',
      retryWeek: ctx.clampWeek(Math.min(...scrapped.map((po) => po.week)) + 1),
      links: [
        { role: 'cause', text: `The production orders due by week ${W} lost ${scrap} ${name}${scrap === 1 ? '' : 's'} to scrap, so fewer good units came out than were started.`, week: W, ref: scrapped[0].id },
        { role: 'decision', text: `Size each order for the yield: the need ÷ (1 − scrap rate). With ${Math.round((s.config.scrapRate ?? 0) * 100)}% scrap, 20 good bikes take ${Math.ceil(20 / (1 - (s.config.scrapRate ?? 0)) - 1e-9)} starts.`, week: scrapped[0].week },
      ],
    };
  }

  return {
    key: `no-order:${W}`,
    fix: 'plan-production',
    retryWeek: ctx.clampWeek(W - 1),
    links: [
      { role: 'cause', text: `Not enough ${name}s were on released production orders due by week ${W}. The shop only builds what an order tells it to.`, week: W },
      { role: 'decision', text: `Compare the customer orders due each week with the production orders due the same week, and cover the gap before it reaches the shop.`, week: ctx.clampWeek(W - 1) },
    ],
  };
}

// ---------- Rule 2: invoices paid without a clean match ----------

function unmatchedPaymentChains(ctx: Ctx): CauseChain[] {
  const paid = ctx.s.docs.invoices.filter((i) => i.paid && i.matchStatus !== 'matched' && (i.paidWeek ?? 0) >= ctx.start);
  return paid.map((inv) => {
    const over = -ctx.s.finance.ledger
      .filter((e) => e.category === 'overpayment' && e.ref === inv.id)
      .reduce((t, e) => t + e.amount, 0);
    const noReceipt = inv.matchStatus === 'awaiting_receipt';
    return {
      id: `unmatched:${inv.id}`,
      kpis: ['invoicesPaidUnmatched'],
      title: `${inv.id} was paid without a clean 3-way match`,
      count: 1,
      fix: noReceipt ? 'post-receipts' : 'dispute-invoices',
      retryWeek: ctx.clampWeek(inv.paidWeek ?? inv.week),
      poId: inv.poId,
      focus: noReceipt ? ['receipt', 'invoice', 'payment'] : ['po', 'invoice', 'payment'],
      links: [
        {
          role: 'outcome',
          text: over > 0 ? `You paid ${usd(over)} more than the PO and goods receipt support.` : `You paid ${inv.id} before it could be checked.`,
          week: inv.paidWeek,
          ref: inv.id,
        },
        {
          role: 'cause',
          text: noReceipt
            ? `No goods receipt was posted for ${inv.poId}, so nobody had confirmed what arrived.`
            : `${inv.id} did not match ${inv.poId}: ${inv.matchNotes.join(' ')}`,
          week: inv.week,
          ref: inv.id,
        },
        {
          role: 'decision',
          text: noReceipt
            ? `You paid it in week ${inv.paidWeek}. Post the goods receipt first, then pay once it matches.`
            : `You paid it in week ${inv.paidWeek} instead of disputing it. A dispute gets a corrected invoice the next week.`,
          week: inv.paidWeek,
        },
      ],
    };
  });
}

// ---------- Rule 3: late fees ----------

function lateFeeChains(ctx: Ctx): CauseChain[] {
  const { s } = ctx;
  const fees = s.finance.ledger.filter((e) => e.category === 'late_fee' && e.week >= ctx.start);
  return fees.flatMap((fee) => {
    const inv = s.docs.invoices.find((i) => i.id === fee.ref);
    if (!inv) return [];
    const D = fee.week;
    const gr = s.docs.receipts.find((r) => r.poId === inv.poId);
    const shp = s.docs.shipments.find((x) => x.poId === inv.poId);
    const why = reasonUnpaid(inv, gr ? gr.week : undefined, D);
    return [
      {
        id: `late-fee:${inv.id}`,
        kpis: ['invoicesPastDue'] as DebriefKpi[],
        title: `${inv.id} went past due`,
        count: 1,
        fix: why.fix,
        retryWeek: ctx.clampWeek(why.fix === 'post-receipts' && shp ? shp.week : D),
        poId: inv.poId,
        focus: why.fix === 'post-receipts' ? ['receipt', 'invoice', 'payment'] : ['invoice', 'payment'],
        links: [
          { role: 'outcome', text: `${getVendor(s, inv.vendorId).name} charged a ${usd(-fee.amount)} late fee in week ${D}.`, week: D, ref: inv.id },
          { role: 'cause', text: `${inv.id} was due in week ${D} and was not paid by then.`, week: D, ref: inv.id },
          { role: 'decision', text: why.text, week: why.fix === 'post-receipts' && shp ? shp.week : D },
        ],
      },
    ];
  });
}

function reasonUnpaid(inv: VendorInvoice, grWeek: number | undefined, dueWeek: number): { fix: FixKind; text: string } {
  if (grWeek === undefined || grWeek > dueWeek) {
    return {
      fix: 'post-receipts',
      text: `No goods receipt was posted for ${inv.poId} by week ${dueWeek}, so the invoice could never match. Receive deliveries the week they arrive.`,
    };
  }
  if (inv.matchNotes.some((n) => /billed/.test(n)) && inv.matchStatus !== 'matched') {
    return {
      fix: 'dispute-invoices',
      text: `It was blocked by a variance and was not disputed in time. Dispute a bad invoice right away; the due date moves when the vendor corrects it.`,
    };
  }
  return {
    fix: 'pay-on-time',
    text: `It matched, but it was not paid by week ${dueWeek}. Check the invoice inbox every week and pay what is due.`,
  };
}

// ---------- Rule 4: too much inventory ----------

function inventoryChains(ctx: Ctx): CauseChain[] {
  const { s } = ctx;
  const history = s.kpiHistory.filter((k) => k.week >= ctx.start);
  if (!history.length) return [];
  const peak = history.reduce((a, b) => (b.inventoryValue > a.inventoryValue ? b : a));

  const weeklyUse: Record<string, number> = {};
  for (const d of s.config.demand) {
    const bom = s.master.boms.find((b) => b.parentId === d.materialId);
    for (const l of bom?.lines ?? []) weeklyUse[l.componentId] = (weeklyUse[l.componentId] ?? 0) + d.meanPerWeek * l.qty;
  }

  // Receipts up to the peak, largest value first. Only player POs count.
  const big = s.docs.receipts
    .filter((r) => r.week <= peak.week)
    .map((r) => {
      const po = s.docs.pos.find((p) => p.id === r.poId)!;
      const line = po.lines[0];
      const use = weeklyUse[line.materialId] ?? 0;
      return { r, po, line, weeks: use ? line.qty / use : 0, value: line.qty * getMaterial(s, line.materialId).standardCost };
    })
    .filter((x) => x.po.week >= ctx.start && x.weeks >= 3)
    .sort((a, b) => b.value - a.value);
  if (!big.length) return [];
  const top = big[0];
  const name = ctx.part(top.line.materialId);
  return [
    {
      id: `inventory:${top.po.id}`,
      kpis: ['avgInventoryValue'],
      title: 'Inventory piled up',
      count: big.length,
      fix: 'smaller-orders',
      retryWeek: ctx.clampWeek(top.po.week),
      poId: top.po.id,
      focus: ['po', 'receipt'],
      links: [
        { role: 'outcome', text: `Inventory peaked at ${usd(peak.inventoryValue)} in week ${peak.week}. Stock costs money to hold and ties up cash.`, week: peak.week },
        {
          role: 'cause',
          text: `${top.r.id} put ${top.line.qty} ${name}s into stock in week ${top.r.week}, about ${round2(top.weeks).toFixed(1)} weeks of use.${big.length > 1 ? ` ${plural(big.length - 1, 'other order')} also brought 3+ weeks of stock.` : ''}`,
          week: top.r.week,
          ref: top.r.id,
        },
        {
          role: 'decision',
          text: `You ordered ${top.line.qty} at once on ${top.po.id} in week ${top.po.week}. Order what covers lead time plus a small buffer, and order again next week.`,
          week: top.po.week,
        },
      ],
    },
  ];
}

// ---------- Rule 5: maverick buying ----------

function maverickChains(ctx: Ctx): CauseChain[] {
  const pos = ctx.s.docs.pos.filter((p) => !p.prId && p.week >= ctx.start);
  if (!pos.length) return [];
  const first = pos[0];
  return [
    {
      id: 'maverick',
      kpis: ['posWithoutRequisition'],
      title: pos.length > 1 ? `${pos.length} POs skipped the requisition` : `${first.id} skipped the requisition`,
      count: pos.length,
      fix: 'use-requisitions',
      retryWeek: ctx.clampWeek(first.week),
      poId: first.id,
      focus: ['requisition', 'po'],
      links: [
        { role: 'outcome', text: `${pos.map((p) => p.id).join(', ')} ${pos.length > 1 ? 'went to vendors' : 'went to a vendor'} with no approved requisition.`, week: first.week, ref: first.id },
        { role: 'cause', text: 'Without a requisition nobody checked the need, the budget or the vendor. Auditors call this maverick buying.' },
        { role: 'decision', text: `In week ${first.week} you sent ${first.id} directly. Create a requisition, approve it, then turn it into the PO.`, week: first.week },
      ],
    },
  ];
}
