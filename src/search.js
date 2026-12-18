const STOPWORDS = new Set([
  'a','an','the','is','are','am','was','were','be','been','being',
  'i','me','my','we','our','you','your','he','she','they','them','their',
  'it','its','this','that','these','those',
  'do','does','did','can','could','should','would','will','may','might',
  'how','what','when','where','who','why','which',
  'to','of','in','on','for','and','or','but','if','then','so','than',
  'at','by','from','with','about','into','up','down','out','over','under',
  'as','not','no','yes','please','tell','show','give','get','need','want',
]);

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  if (!text) return [];
  return normalizeText(text).split(' ').filter(Boolean);
}

function stemToken(token) {
  // Very light stemming for common FAQ forms.
  if (token.length <= 3) return token;
  let t = token;
  if (t === 'instalment' || t === 'instalments') t = 'installment';
  if (t.length <= 3) return t;
  if (t.endsWith('ies') && t.length > 4) return t.slice(0, -3) + 'y';
  if (t.endsWith('ing') && t.length > 5) return t.slice(0, -3);
  if (t.endsWith('ed') && t.length > 4) return t.slice(0, -2);
  if (t.endsWith('es') && t.length > 4) return t.slice(0, -2);
  if (t.endsWith('s') && t.length > 4) return t.slice(0, -1);
  return t;
}

export function contentTokens(query) {
  return tokenize(query).filter((t) => !STOPWORDS.has(t)).map(stemToken);
}

export function hasMeaningfulQuery(query) {
  return contentTokens(query).length > 0;
}

export function searchFaqs({ query, role, faqs }) {
  const qTokens = contentTokens(query);
  if (qTokens.length === 0) return [];

  const qNorm = normalizeText(query);
  const qPhrases = qNorm;

  const candidates = faqs.filter((faq) => {
    if (faq.audience === 'all') return true;
    if (faq.audience === 'internal') return role === 'coach';
    return false;
  });

  const scored = [];
  for (const faq of candidates) {
    const questionNorm = normalizeText(faq.question);
    const answerNorm = normalizeText(faq.answer);
    const categoryNorm = normalizeText(faq.category);

    const questionTokens = new Set(tokenize(faq.question).map(stemToken));
    const answerTokens = new Set(tokenize(faq.answer).map(stemToken));
    const categoryTokens = new Set(tokenize(faq.category).map(stemToken));

    let score = 0;
    let matched = 0;

    for (const qt of qTokens) {
      let tokenMatched = false;
      const qMatch = (t) => t === qt || (qt.length >= 4 && t.length >= 4 && (t.startsWith(qt) || qt.startsWith(t)));

      if (questionTokens.has(qt)) {
        score += 4;
        tokenMatched = true;
      } else if ([...questionTokens].some(qMatch)) {
        score += 2;
        tokenMatched = true;
      }

      if (answerTokens.has(qt)) {
        score += 1;
        tokenMatched = true;
      } else if ([...answerTokens].some(qMatch)) {
        score += 0.5;
        tokenMatched = true;
      }

      if (categoryTokens.has(qt)) {
        score += 1;
        tokenMatched = true;
      }

      if (tokenMatched) matched += 1;
    }

    // Phrase / near-phrase bonus.
    if (qPhrases && questionNorm.includes(qPhrases)) score += 8;
    else {
      // bonus for many question token overlaps
      const qMatch = (t, qt) => t === qt || (qt.length >= 4 && t.length >= 4 && (t.startsWith(qt) || qt.startsWith(t)));
      const qInQuestion = qTokens.filter((qt) => questionTokens.has(qt) || [...questionTokens].some((t) => qMatch(t, qt))).length;
      if (qInQuestion >= Math.max(2, Math.ceil(qTokens.length * 0.6))) score += 3;
    }

    // Small bonus for exact "mentor session" style overlapping important terms.
    if (qTokens.includes('mentor') && questionTokens.has('mentor')) score += 1;
    if (qTokens.includes('session') && questionTokens.has('session')) score += 1;

    if (matched > 0 && score > 0) {
      scored.push({ faq, score, matched });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.faq.updated_at !== a.faq.updated_at) return b.faq.updated_at.localeCompare(a.faq.updated_at);
    return a.faq.faq_id.localeCompare(b.faq.faq_id);
  });

  if (scored.length === 0) return [];
  const top = scored[0].score;
  const minScore = qTokens.length <= 1 ? 1 : Math.max(3, top * 0.55);
  const minMatched = Math.max(1, Math.ceil(qTokens.length * 0.5));
  return scored
    .filter((s) => s.score >= minScore && s.matched >= minMatched)
    .slice(0, 5)
    .map((s) => s.faq);
}
