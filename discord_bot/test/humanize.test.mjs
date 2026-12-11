import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanMessages, readingDelay, typingDelay } from '../humanize.mjs'
import { parseHumanDecision } from '../human-prompt.mjs'

test('les délais augmentent avec la longueur et restent bornés', () => {
  const fixed = () => 0.5
  assert.ok(readingDelay('hello', fixed) < readingDelay('x'.repeat(150), fixed))
  assert.ok(typingDelay('ok', fixed) < typingDelay('x'.repeat(100), fixed))
  assert.ok(typingDelay('x'.repeat(5000), () => 1) <= 8750)
  assert.ok(typingDelay('', () => 0) >= 500)
})

test('cleanMessages retire le préfixe du nom, les vides et limite à trois messages', () => {
  const result = cleanMessages(['Marcel : salut', '  ', 'deux', 'trois', 'quatre'], { botName: 'Marcel' })
  assert.deepEqual(result, ['salut', 'deux', 'trois'])
  assert.deepEqual(cleanMessages('seul message'), ['seul message'])
  assert.deepEqual(cleanMessages(null), [])
})

test('parseHumanDecision accepte ignore, réaction valide et réponse, rejette le reste', () => {
  assert.equal(parseHumanDecision('{"action":"ignore"}'), null)
  assert.deepEqual(parseHumanDecision('{"action":"react","emoji":"😏"}'), { action: 'react', emoji: '😏' })
  assert.equal(parseHumanDecision('{"action":"react","emoji":"🚀"}'), null)
  assert.equal(parseHumanDecision('{"action":"react","emoji":"😏"}', { allowEmoji: false }), null)
  assert.deepEqual(parseHumanDecision('```json\n{"action":"reply","messages":["a","b"]}\n```'), { action: 'reply', messages: ['a', 'b'] })
  assert.deepEqual(parseHumanDecision('{"action":"reply","text":"salut"}'), { action: 'reply', messages: ['salut'] })
  assert.equal(parseHumanDecision('pas du json'), null)
})
