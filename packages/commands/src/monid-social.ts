import { field, firestore, firestoreDocumentName, FirestoreError, value } from '../../db/src/firestore.js';
import { createMonidSocialClient, nextReservation } from '../../research/src/monid-social.js';

const PATH = 'monidUsage/social';
async function reserve() {
  for (let attempt = 0; attempt < 5; attempt++) {
    let doc: any = null;
    try { doc = await firestore('/' + PATH); }
    catch (error) { if (!(error instanceof FirestoreError && error.status === 404)) throw error; }
    const previous = doc ? value(doc.fields?.timestamps) : [];
    const timestamps = nextReservation(previous, Date.now());
    try {
      await firestore(':commit', { method: 'POST', body: JSON.stringify({ writes: [{
        update: { name: firestoreDocumentName(PATH), fields: { timestamps: field(timestamps) } },
        currentDocument: doc ? { updateTime: doc.updateTime } : { exists: false }
      }] }) });
      return;
    } catch (error) {
      if (error instanceof FirestoreError && [409, 412].includes(error.status)) continue;
      throw error;
    }
  }
  throw new Error('Monid shared quota reservation failed');
}
export const monidSocial = createMonidSocialClient({ reserve });
