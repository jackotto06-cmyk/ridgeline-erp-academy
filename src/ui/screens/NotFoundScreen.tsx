import { ButtonLink, PageTitle } from '../components/ui';

export function NotFoundScreen() {
  return (
    <div>
      <PageTitle title="That page is not here">It may have moved, or the link is incomplete.</PageTitle>
      <ButtonLink to="/modules">Go to the module map</ButtonLink>
    </div>
  );
}
