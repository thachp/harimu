/** #1727: v1 HTTP JSON Schemas for signed-in player reads part 5. Live handlers only. No flag, no runtime change.
 *  Checker is the same JSON Schema subset as tests/protocol-schemas-signed-in-reads-part3-1727.test.mjs. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { localRuntime } from './helpers/local-runtime.mjs';

const read = file => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
const names = ['town-hall', 'debate', 'polling', 'notables'];
const schemas = Object.fromEntries(names.map(name => [name, read(`protocol/schemas/v1/http/${name}.json`)]));
const errorOff = read('protocol/schemas/v1/http/error-envelope.json');
const DAY = 24 * 3600;
const slate = [{ id: 'ines-varro', name: 'Ines Varro', platform: 'p' }, { id: 'tobin-achterberg', name: 'Tobin Achterberg', platform: 'p' }, { id: 'mara-quell', name: 'Mara Quell', platform: 'p' }];

const typeOk = (type, value) => {
  if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
  if (type === 'array') return Array.isArray(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'null') return value === null;
  return typeof value === type;
};
function problems(schema, value, path = '$') {
  const errors = [];
  if ('const' in schema && value !== schema.const) errors.push(`${path} const`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} enum`);
  const types = schema.type === undefined ? null : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (types && !types.some(type => typeOk(type, value))) errors.push(`${path} type`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path} minimum`);
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path} maximum`);
  }
  if (typeof value === 'string' && schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} pattern`);
  if (value !== null && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.required || schema.additionalProperties === false)) {
    for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${path}.${key} required`);
    if (schema.additionalProperties === false) for (const key of Object.keys(value)) if (!schema.properties?.[key]) errors.push(`${path}.${key} unexpected`);
    for (const [key, sub] of Object.entries(schema.properties ?? {})) if (key in value) errors.push(...problems(sub, value[key], `${path}.${key}`));
  }
  if (Array.isArray(value) && (schema.items || schema.minItems !== undefined || schema.maxItems !== undefined)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} minItems`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) errors.push(`${path} maxItems`);
    if (schema.items) value.forEach((item, i) => errors.push(...problems(schema.items, item, `${path}[${i}]`)));
  }
  return errors;
}
const ok = (schema, value) => { const found = problems(schema, value); assert.deepEqual(found, [], `${found.join('; ')} ${JSON.stringify(value).slice(0, 280)}`); };
const closed = (schema, path = '$') => {
  const types = schema.type === undefined ? [] : (Array.isArray(schema.type) ? schema.type : [schema.type]);
  if (schema.properties || types.includes('object')) assert.equal(schema.additionalProperties, false, path);
  for (const [key, sub] of Object.entries(schema.properties ?? {})) closed(sub, `${path}.${key}`);
  if (schema.items) closed(schema.items, `${path}[]`);
};

test('the four signed-in read schemas pin required lists, types and closed objects', () => {
  for (const name of names) {
    assert.equal(schemas[name].$schema, 'https://json-schema.org/draft/2020-12/schema');
    closed(schemas[name], name);
  }
  const required = {
    'town-hall': ['enabled', 'electionId', 'halls', 'ai', 'eligibility'],
    debate: ['enabled', 'electionId', 'debate', 'ai', 'eligibility'],
    polling: ['polling', 'eligible'],
    notables: ['profile', 'topics', 'dailyLimit', 'budget', 'enabled', 'source', 'reportsEnabled', 'reason'],
  };
  for (const [name, keys] of Object.entries(required)) assert.deepEqual(schemas[name].required, keys, name);
  assert.equal(schemas['town-hall'].properties.enabled.const, true);
  assert.equal(schemas['town-hall'].properties.electionId.const, 'kindle-presidential-poc-1');
  assert.equal(schemas['town-hall'].properties.halls.items.properties.stage.enum.join(','), 'waiting,open,closed');
  assert.deepEqual(schemas['town-hall'].properties.halls.items.properties.opensAt.type, ['integer', 'null']);
  assert.equal(schemas['town-hall'].properties.halls.items.properties.opensAt.minimum, undefined, 'a stored instant stays unbounded');
  assert.equal(schemas['town-hall'].properties.halls.items.properties.questions.items.properties.answer.properties.ai.const, true);
  assert.equal(schemas['town-hall'].properties.ai.properties.badge.const, true);
  assert.equal(schemas.debate.properties.debate.properties.stage.enum.join(','), 'waiting,open,closed');
  assert.deepEqual(schemas.debate.properties.debate.properties.transcript.type, ['array', 'null']);
  assert.equal(schemas.debate.properties.debate.properties.transcript.items.properties.answers.items.properties.source.enum.join(','), 'ai,fallback');
  assert.equal(schemas.debate.properties.ai.properties.badge.const, true);
  assert.deepEqual(schemas.polling.properties.polling.type, ['object', 'null']);
  assert.deepEqual(schemas.polling.properties.polling.properties.myAnswer.type, ['string', 'null']);
  assert.equal(schemas.polling.properties.polling.properties.poll.properties.publishedAt.minimum, undefined);
  assert.equal(schemas.notables.properties.dailyLimit.const, 20);
  assert.equal(schemas.notables.properties.source.const, 'authored');
  assert.deepEqual(schemas.notables.properties.topics.required, ['work', 'news', 'institutions']);
  assert.ok(problems(schemas['town-hall'], { enabled: true, electionId: 'kindle-presidential-poc-1', halls: [], ai: { disclosure: 'x', badge: true } }).some(e => e.includes('eligibility')));
  assert.ok(problems(schemas['town-hall'], { enabled: true, electionId: 'kindle-presidential-poc-1', halls: [], ai: { disclosure: 'x', badge: true }, eligibility: { eligible: false, scope: 'tier1', reason: 'x', verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } }, extra: 1 }).includes('$.extra unexpected'));
  assert.ok(problems(schemas.debate, { enabled: true, electionId: 'kindle-presidential-poc-1', debate: { id: 'd', stage: 'waiting', opensAt: null, closesAt: null, asked: false, questions: [], transcript: null, usingFallback: false }, ai: { badge: true } }).some(e => e.includes('eligibility')));
  assert.ok(problems(schemas.debate, { enabled: true, electionId: 'kindle-presidential-poc-1', debate: { id: 'd', stage: 'tabloid', opensAt: null, closesAt: null, asked: false, questions: [], transcript: null, usingFallback: false }, ai: { badge: true }, eligibility: { eligible: false, scope: 'tier1', reason: 'x', verification: { tier: 0, countedActionsEligible: false, status: 'unavailable', reason: 'x' } } }).some(e => e.includes('enum')));
  assert.ok(problems(schemas.polling, { polling: null }).some(e => e.includes('eligible')));
  assert.ok(problems(schemas.polling, { eligible: true, polling: { open: true, candidates: [], myAnswer: null } }).some(e => e.includes('poll')));
  assert.ok(problems(schemas.notables, { profile: { id: 'k', name: 'n', role: 'r', persona: 'p', introduction: 'i' }, topics: { work: { label: 'l', question: 'q', authored: 'a' }, news: { label: 'l', question: 'q', authored: 'a' }, institutions: { label: 'l', question: 'q', authored: 'a' } }, dailyLimit: 20, budget: {}, enabled: false, source: 'authored', reportsEnabled: false }).some(e => e.includes('reason')));
  assert.ok(problems(schemas.notables, { profile: { id: 'k', name: 'n', role: 'r', persona: 'p', introduction: 'i' }, topics: { work: { label: 'l', question: 'q', authored: 'a' }, news: { label: 'l', question: 'q', authored: 'a' }, institutions: { label: 'l', question: 'q', authored: 'a' } }, dailyLimit: 20, budget: { day: 'd', nextDay: 'n', reservedMicroUsd: 0, nextDayReservedMicroUsd: 0, remainingMicroUsd: 0, dailyBudgetMicroUsd: 0, pricesVerifiedAt: 'x', priceTableVersion: 1, pricesStale: false, blocked: false, topicMicroUsd: 0, questionMicroUsd: 0 }, enabled: false, source: 'model', reportsEnabled: false, reason: 'x' }).some(e => e.includes('const')));
});

for (const backend of ['sqlite', 'postgres']) test(`${backend}: live signed-in reads match the v1 HTTP schemas`, async t => {
  const r = await localRuntime({ backend, accountElection: true }); t.after(() => r.close());
  const townOff = await r.call('town-hall');
  assert.equal(townOff.status, 404); assert.deepEqual(townOff.data, { enabled: false });
  const debateOff = await r.call('debate');
  assert.equal(debateOff.status, 404); assert.deepEqual(debateOff.data, { enabled: false });
  const pollOff = await r.call('polling');
  assert.equal(pollOff.status, 404); ok(errorOff, pollOff.data);
  const notablesOut = await r.call('notables');
  assert.equal(notablesOut.status, 401); ok(errorOff, notablesOut.data);

  r.setFixtureEnv('HARIMU_TOWN_HALLS_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_DEBATE_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_KINDLE_POLLING_ENABLED', 'true');
  for (const route of ['town-hall', 'debate', 'polling']) {
    const signedOut = await r.call(route);
    assert.equal(signedOut.status, 401); ok(errorOff, signedOut.data);
  }

  const waitingHall = await r.call('town-hall', 'alice');
  assert.equal(waitingHall.status, 200); ok(schemas['town-hall'], waitingHall.data);
  assert.equal(waitingHall.data.halls[0].stage, 'waiting'); assert.deepEqual(waitingHall.data.halls[0].questions, []);
  const openAt = Math.floor(r.now / 1000);
  r.setFixtureEnv('HARIMU_TOWN_HALL_OPEN_AT', String(openAt));
  const openHall = await r.call('town-hall', 'alice');
  ok(schemas['town-hall'], openHall.data); assert.equal(openHall.data.halls[0].stage, 'open');
  const asked = await r.call('town-hall', 'alice', { action: 'ask', candidateId: 'ines-varro', requestId: randomUUID(), text: 'What will you do about jobs and trade?' });
  assert.equal(asked.status, 200, JSON.stringify(asked.data));
  const hallOpen = await r.call('town-hall', 'bob');
  ok(schemas['town-hall'], hallOpen.data);
  const question = hallOpen.data.halls.find(h => h.candidateId === 'ines-varro').questions[0];
  assert.equal(question.mine, false); assert.equal(question.answer, null); assert.equal(question.answerStatus, 'none');
  assert.equal((await r.call('town-hall', 'bob', { action: 'vote', questionId: question.id, requestId: randomUUID() })).status, 200);
  r.setNow((openAt + DAY + 5) * 1000);
  const closedHall = await r.call('town-hall', 'alice');
  ok(schemas['town-hall'], closedHall.data);
  const closedQ = closedHall.data.halls.find(h => h.candidateId === 'ines-varro').questions[0];
  assert.equal(closedHall.data.halls[0].stage, 'closed'); assert.equal(closedQ.selected, true); assert.equal(closedQ.answerStatus, 'pending');
  await r.db.prepare('INSERT INTO town_hall_answers (question_id,hall_id,answer_text,answered_at) VALUES (?,?,?,?)').bind(closedQ.id, closedHall.data.halls.find(h => h.candidateId === 'ines-varro').id, 'Steady work comes first.', openAt + DAY + 6).run();
  const answered = await r.call('town-hall', 'alice');
  ok(schemas['town-hall'], answered.data);
  assert.equal(answered.data.halls.find(h => h.candidateId === 'ines-varro').questions[0].answer.ai, true);
  const badHall = structuredClone(answered.data); delete badHall.eligibility.verification;
  assert.ok(problems(schemas['town-hall'], badHall).some(e => e.includes('verification')));
  badHall.eligibility = structuredClone(answered.data.eligibility); badHall.halls[0].opensAt = '1';
  assert.ok(problems(schemas['town-hall'], badHall).some(e => e.includes('opensAt')));

  const waitingDebate = await r.call('debate', 'alice');
  assert.equal(waitingDebate.status, 200); ok(schemas.debate, waitingDebate.data);
  assert.equal(waitingDebate.data.debate.stage, 'waiting'); assert.equal(waitingDebate.data.debate.transcript, null);
  r.setFixtureEnv('HARIMU_DEBATE_OPEN_AT', String(Math.floor(r.now / 1000)));
  const openDebate = await r.call('debate', 'alice');
  ok(schemas.debate, openDebate.data); assert.equal(openDebate.data.debate.stage, 'open');
  assert.equal((await r.call('debate', 'alice', { action: 'ask', requestId: randomUUID(), text: 'How will income tax serve every resident?' })).status, 200);
  r.setNow(r.now + (DAY + 5) * 1000);
  const closedDebate = await r.call('debate', 'alice');
  ok(schemas.debate, closedDebate.data);
  assert.equal(closedDebate.data.debate.stage, 'closed'); assert.equal(closedDebate.data.debate.usingFallback, true);
  assert.equal(closedDebate.data.debate.transcript[0].answers.length, 3); assert.equal(closedDebate.data.debate.transcript[0].answers[0].source, 'fallback');
  const badDebate = structuredClone(closedDebate.data); delete badDebate.debate.usingFallback;
  assert.ok(problems(schemas.debate, badDebate).some(e => e.includes('usingFallback')));
  badDebate.debate = structuredClone(closedDebate.data.debate); badDebate.debate.asked = 'yes';
  assert.ok(problems(schemas.debate, badDebate).some(e => e.includes('asked')));

  const noElection = await r.call('polling', 'alice');
  assert.equal(noElection.status, 200); ok(schemas.polling, noElection.data); assert.equal(noElection.data.polling, null);
  const pollOpen = Math.floor(r.now / 1000);
  await r.db.prepare("INSERT INTO civic_elections (id,nation_id,candidates_json,opens_at,closes_at) VALUES ('kindle-presidential-poc-1','kindle',?,?,?)").bind(JSON.stringify(slate), pollOpen, pollOpen + 259200).run();
  const emptyPoll = await r.call('polling', 'alice');
  ok(schemas.polling, emptyPoll.data); assert.equal(emptyPoll.data.polling.open, true); assert.equal(emptyPoll.data.polling.poll, null); assert.equal(emptyPoll.data.polling.myAnswer, null);
  assert.equal((await r.call('polling', 'alice', { action: 'answer', candidateId: 'mara-quell', requestId: 'req-1727-p5a' })).status, 200);
  const answeredPoll = await r.call('polling', 'alice');
  ok(schemas.polling, answeredPoll.data); assert.equal(answeredPoll.data.polling.myAnswer, 'mara-quell');
  const day = Math.floor(r.now / 86400000);
  await r.db.prepare('INSERT INTO kindle_poll_snapshots (election_id,poll_day,n,margin_tenths,shares_json,published_at) VALUES (?,?,?,?,?,?)').bind('kindle-presidential-poc-1', day, 10, 350, JSON.stringify([{ candidateId: 'ines-varro', share: 10 }, { candidateId: 'tobin-achterberg', share: 30 }, { candidateId: 'mara-quell', share: 60 }]), Math.floor(r.now / 1000)).run();
  const published = await r.call('polling', 'alice');
  ok(schemas.polling, published.data); assert.equal(published.data.polling.poll.shares[2].share, 60); assert.equal(published.data.eligible, true);
  const badPoll = structuredClone(published.data); delete badPoll.eligible;
  assert.ok(problems(schemas.polling, badPoll).some(e => e.includes('eligible')));
  badPoll.eligible = true; badPoll.polling = { ...badPoll.polling, open: 'yes' };
  assert.ok(problems(schemas.polling, badPoll).some(e => e.includes('open')));

  const notablesOff = await r.call('notables', 'alice');
  assert.equal(notablesOff.status, 200); ok(schemas.notables, notablesOff.data);
  assert.equal(notablesOff.data.enabled, false); assert.equal(notablesOff.data.source, 'authored'); assert.equal(notablesOff.data.reportsEnabled, false);
  r.setFixtureAiBinding({ async run() { return { response: 'safe' }; } });
  r.setFixtureEnv('HARIMU_NOTABLES_ENABLED', 'true');
  r.setFixtureEnv('HARIMU_REPORTS_ENABLED', 'true');
  const notablesOn = await r.call('notables', 'alice');
  ok(schemas.notables, notablesOn.data);
  assert.equal(notablesOn.data.enabled, true); assert.equal(notablesOn.data.reportsEnabled, true); assert.equal(notablesOn.data.dailyLimit, 20);
  const badNotes = structuredClone(notablesOn.data); delete badNotes.budget.remainingMicroUsd;
  assert.ok(problems(schemas.notables, badNotes).some(e => e.includes('remainingMicroUsd')));
  badNotes.budget = structuredClone(notablesOn.data.budget); badNotes.profile = { ...badNotes.profile, extra: 1 };
  assert.ok(problems(schemas.notables, badNotes).some(e => e.includes('unexpected')));
});
