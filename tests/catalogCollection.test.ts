import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Document } from '../src/domain/documents.ts';
import {
  addDocumentToCollection,
  removeDocumentFromCollection,
} from '../src/services/catalogCollection.ts';

const catalogDocument = {
  id: 'catalog-123',
  title: 'Book',
  author: 'Author',
  category: 'Fiction',
  cover_url: null,
  reading_time: 1,
  summary: '',
  chapters: [],
  is_featured: false,
  created_at: '2026-11-02T00:00:00.000Z',
  origin: 'catalog_import',
  visibility: 'shared',
  uploaded_by: null,
} satisfies Document;

describe('addDocumentToCollection', () => {
  it('creates membership for a shared canonical document without copying it', async () => {
    const calls: Array<{ userId: string; documentId: string }> = [];
    const result = await addDocumentToCollection({
      async addMembership(userId, documentId) {
        calls.push({ userId, documentId });
      },
    }, 'user-123', catalogDocument);

    assert.deepEqual(calls, [{ userId: 'user-123', documentId: catalogDocument.id }]);
    assert.equal(result, catalogDocument);
  });

  it('rejects private books and owned uploads', async () => {
    let called = false;
    const store = {
      async addMembership() {
        called = true;
      },
    };

    await assert.rejects(
      addDocumentToCollection(store, 'user-123', {
        ...catalogDocument,
        visibility: 'private',
      }),
      /Only accessible shared books/,
    );
    await assert.rejects(
      addDocumentToCollection(store, 'user-123', {
        ...catalogDocument,
        origin: 'user_upload',
        uploaded_by: 'user-123',
      }),
      /Only accessible shared books/,
    );
    assert.equal(called, false);
  });

  it('surfaces membership persistence errors', async () => {
    await assert.rejects(
      addDocumentToCollection({
        async addMembership() {
          throw new Error('Membership insert failed.');
        },
      }, 'user-123', catalogDocument),
      /Membership insert failed/,
    );
  });

  it('removes only the requesting user membership for a shared catalog document', async () => {
    const calls: Array<{ userId: string; documentId: string }> = [];
    await removeDocumentFromCollection({
      async addMembership() {},
      async removeMembership(userId, documentId) {
        calls.push({ userId, documentId });
      },
    }, 'user-456', catalogDocument);

    assert.deepEqual(calls, [{ userId: 'user-456', documentId: catalogDocument.id }]);
  });

  it('rejects removal of an owned upload', async () => {
    let called = false;
    await assert.rejects(
      removeDocumentFromCollection({
        async addMembership() {},
        async removeMembership() {
          called = true;
        },
      }, 'user-123', {
        ...catalogDocument,
        origin: 'user_upload',
        uploaded_by: 'user-123',
      }),
      /Only personal saves/,
    );
    assert.equal(called, false);
  });
});


it('saves a shared upload and removes its membership even after the owner makes it private', async () => {
  const upload: Document = { ...catalogDocument, origin: 'user_upload', uploaded_by: 'other-user' };
  const actions: string[][] = [];
  const store = {
    async addMembership(userId: string, id: string) { actions.push(['save', userId, id]); },
    async removeMembership(userId: string, id: string) { actions.push(['remove', userId, id]); },
  };
  assert.equal(await addDocumentToCollection(store, 'reader', upload), upload);
  await removeDocumentFromCollection(store, 'reader', { ...upload, visibility: 'private' });
  assert.deepEqual(actions, [['save', 'reader', upload.id], ['remove', 'reader', upload.id]]);
});
