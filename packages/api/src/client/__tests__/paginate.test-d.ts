import { describe, expectTypeOf, it } from 'vitest';

import type { Client } from '../sdkClient';
import { getProject } from '../../generated/sdk/getProject.gen';
import { listOrgs } from '../../generated/sdk/listOrgs.gen';
import { listProjectCustomPrompts } from '../../generated/sdk/listProjectCustomPrompts.gen';
import { listProjectGlossary } from '../../generated/sdk/listProjectGlossary.gen';
import { listProjects } from '../../generated/sdk/listProjects.gen';
import type {
  ListOrgsResponse,
  ListProjectCustomPromptsResponse,
  ListProjectGlossaryResponse,
  ListProjectsResponse,
} from '../../generated/types.gen';
import { paginate } from '../paginate';

declare const client: Client;

describe('paginate', () => {
  it('infers the item type from the list operation', () => {
    expectTypeOf(paginate(listProjects, { client })).toEqualTypeOf<
      AsyncGenerator<ListProjectsResponse['items'][number]>
    >();
    expectTypeOf(paginate(listOrgs, { client })).toEqualTypeOf<
      AsyncGenerator<ListOrgsResponse['items'][number]>
    >();
  });

  it('infers filtered items without a cursor or explicit limit', () => {
    const options = {
      client,
      path: { projectId: 'p' },
      query: { locale: ['fr'] },
    };
    expectTypeOf(paginate(listProjectGlossary, options)).toEqualTypeOf<
      AsyncGenerator<ListProjectGlossaryResponse['items'][number]>
    >();
    expectTypeOf(paginate(listProjectCustomPrompts, options)).toEqualTypeOf<
      AsyncGenerator<ListProjectCustomPromptsResponse['items'][number]>
    >();
  });

  it('keeps the required filters and path of the list operation', () => {
    const path = { projectId: 'p' };
    // @ts-expect-error project glossary requires a locale selection
    paginate(listProjectGlossary, { client, path });
    // @ts-expect-error locale must be an array
    paginate(listProjectCustomPrompts, {
      client,
      path,
      query: { locale: 'fr' },
    });
    // @ts-expect-error the project path is required
    paginate(listProjectGlossary, { client, query: { locale: ['fr'] } });
  });

  it('rejects operations that do not return a page', () => {
    // @ts-expect-error getProject responses have no items or nextCursor
    paginate(getProject, { client, path: { projectId: 'p' } });
  });
});
