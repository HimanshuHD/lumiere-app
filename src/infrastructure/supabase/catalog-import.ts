import { mapDocument } from './mappers';
import { supabase } from '@/infrastructure/supabase/client';
import type { CatalogImportRequest, CatalogImportStore } from '@/services/catalogImport';

export const supabaseCatalogImportStore: CatalogImportStore = {
  async importOrReuseDocument(request: CatalogImportRequest) {
    const { data, error } = await supabase.functions.invoke<unknown>('opds-fetch', {
      body: { action: 'import', ...request },
    });
    if (error) {
      let detail = error.message;
      if (error.context instanceof Response) {
        const responseBody: unknown = await error.context.clone().json().catch(() => null);
        if (
          typeof responseBody === 'object'
          && responseBody !== null
          && 'error' in responseBody
          && typeof responseBody.error === 'string'
        ) {
          detail = responseBody.error;
          if ('code' in responseBody && typeof responseBody.code === 'string') {
            const retry = 'retryAfterSeconds' in responseBody ? responseBody.retryAfterSeconds : null;
            if (typeof retry === 'number' && Number.isInteger(retry) && retry > 0 && retry <= 86_400) {
              const minutes = Math.ceil(retry / 60);
              const hours = Math.ceil(minutes / 60);
              const wait = retry < 60 ? `${retry} seconds`
                : minutes < 60 ? `${minutes} minute${minutes === 1 ? '' : 's'}`
                  : `${hours} hour${hours === 1 ? '' : 's'}`;
              detail += ` Try again in about ${wait}.`;
            }
            throw new Error(detail);
          }
        }
      }
      throw new Error(`Could not import catalog book: ${detail}`);
    }
    const document = mapDocument(data);
    if (typeof data === 'object' && data !== null &&
      'libraryMembershipAdded' in data && data.libraryMembershipAdded === true) {
      const remaining = 'remainingDailyImports' in data ? data.remainingDailyImports : undefined;
      return {
        ...document,
        libraryMembershipAdded: true,
        remainingDailyImports: typeof remaining === 'number' && Number.isSafeInteger(remaining) && remaining >= 0
          ? remaining : undefined,
      };
    }
    return document;
  },
};
