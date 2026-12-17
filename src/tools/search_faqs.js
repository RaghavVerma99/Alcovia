import { searchFaqs as rankFaqs } from '../search.js';
import { projectFaq } from '../projections.js';

export async function execute(store, caller, { query }) {
  const results = rankFaqs({ query, role: caller.role, faqs: store.listFaqs() });
  return {
    results: results.map(projectFaq),
  };
}
