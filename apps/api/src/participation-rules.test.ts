import { expect, test } from 'vitest'
import { generateAssignments, participationBody, personFits, previewTurns, SHARED_WEEKDAY, takeTurn, teamPlan, type RolePlan } from './participation-rules.js'
import { DIRECTOR_KEY } from './role-rules.js'

const everyone = new Set(['luis', 'pedro', 'juan', 'ana', 'sofia', 'dir', 'beto', 'carla'])
const plan = (over: Partial<RolePlan> = {}): RolePlan => ({
  roleId: 'voices', roleName: 'Voces', habitualIds: [], rotationOn: true, mode: 'SHARED', startsOn: '2026-11-01',
  sequences: [{ weekday: SHARED_WEEKDAY, memberIds: ['luis', 'pedro', 'juan'], nextPersonId: 'luis' }], ...over,
})
// Friday 6, Sunday 8, Friday 13, Sunday 15 November 2026.
const dates = ['2026-11-06', '2026-11-08', '2026-11-13', '2026-11-15']

test('the shared rotation ignores the weekday: Luis, Pedro, Juan, Luis across Friday and Sunday', () => {
  const shared = plan()
  expect(dates.map(date => takeTurn(shared, date, everyone))).toEqual(['luis', 'pedro', 'juan', 'luis'])
})

test('by weekday, each day has its own sequence and a Sunday does not advance Friday', () => {
  const byDay = plan({ mode: 'BY_DAY', sequences: [
    { weekday: 5, memberIds: ['luis', 'pedro'], nextPersonId: 'luis' },
    { weekday: 0, memberIds: ['juan', 'ana'], nextPersonId: 'juan' },
  ] })
  expect(dates.map(date => takeTurn(byDay, date, everyone))).toEqual(['luis', 'juan', 'pedro', 'ana'])
})

test('a weekday without people, a rotation that is off or one that has not started gives nobody a turn', () => {
  const byDay = plan({ mode: 'BY_DAY', sequences: [{ weekday: 5, memberIds: ['luis'], nextPersonId: 'luis' }] })
  expect(takeTurn(byDay, '2026-11-08', everyone)).toBeNull()
  expect(takeTurn(plan({ rotationOn: false }), '2026-11-06', everyone)).toBeNull()
  const later = plan({ startsOn: '2026-11-10' })
  expect([takeTurn(later, '2026-11-06', everyone), takeTurn(later, '2026-11-13', everyone)]).toEqual([null, 'luis'])
})

test('the cursor continues across calls and wraps around: the sequence is not restarted by another batch', () => {
  const shared = plan()
  expect(['2026-11-06', '2026-11-08'].map(date => takeTurn(shared, date, everyone))).toEqual(['luis', 'pedro'])
  expect(['2026-12-04', '2026-12-06', '2026-12-11'].map(date => takeTurn(shared, date, everyone))).toEqual(['juan', 'luis', 'pedro'])
})

test('people removed from the directory are skipped and never take a turn', () => {
  const shared = plan()
  const active = new Set(['luis', 'juan'])
  expect(dates.map(date => takeTurn(shared, date, active))).toEqual(['luis', 'juan', 'luis', 'juan'])
})

test('a preview does not move the saved cursor', () => {
  const shared = plan()
  expect(previewTurns(shared, dates, everyone).map(turn => turn.personId)).toEqual(['luis', 'pedro', 'juan', 'luis'])
  expect(shared.sequences[0].nextPersonId).toBe('luis')
})

test('habitual people (several voices) and the rotation turn are all assigned to the service', () => {
  const [one] = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }], [plan({ habitualIds: ['ana', 'sofia'] })], [], everyone)
  expect(one.map(item => [item.personId, item.source])).toEqual([['ana', 'HABITUAL'], ['sofia', 'HABITUAL'], ['luis', 'ROTATION']])
})

test('a person who is habitual in one role and rotating in another is assigned to both when the church allows it', () => {
  const guitar = plan({ roleId: 'guitar', roleName: 'Guitarra', habitualIds: ['ana'], rotationOn: false })
  const voices = plan({ sequences: [{ weekday: SHARED_WEEKDAY, memberIds: ['ana'], nextPersonId: 'ana' }] })
  const [one] = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }], [guitar, voices], [], everyone)
  expect(one.map(item => [item.roleId, item.personId])).toEqual([['guitar', 'ana'], ['voices', 'ana']])
})

test('two proposals for one person in a forbidden combination are both left pending, with no priority between roles', () => {
  const piano = plan({ roleId: 'piano', roleName: 'Piano', habitualIds: ['ana'], rotationOn: false })
  const guitar = plan({ roleId: 'guitar', roleName: 'Guitarra', habitualIds: ['ana', 'luis'], rotationOn: false })
  const [one] = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }], [guitar, piano], [{ first: 'guitar', second: 'piano' }], everyone)
  expect(one).toEqual([
    { roleId: 'guitar', roleName: 'Guitarra', source: 'HABITUAL', personId: null, pending: 'COMBINATION', proposedPersonId: 'ana' },
    { roleId: 'guitar', roleName: 'Guitarra', source: 'HABITUAL', personId: 'luis', pending: null, proposedPersonId: null },
    { roleId: 'piano', roleName: 'Piano', source: 'HABITUAL', personId: null, pending: 'COMBINATION', proposedPersonId: 'ana' },
  ])
})

test('the service director keeps directing: a proposal that forms a forbidden combination with it stays pending', () => {
  const drums = plan({ roleId: 'drums', roleName: 'Batería', habitualIds: ['dir', 'pedro'], rotationOn: false })
  const [one] = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }], [drums], [{ first: DIRECTOR_KEY, second: 'drums' }], everyone)
  expect(one.map(item => [item.personId, item.pending, item.proposedPersonId])).toEqual([[null, 'COMBINATION', 'dir'], ['pedro', null, null]])
  const [other] = generateAssignments([{ date: '2026-11-06', directorId: 'luis' }], [drums], [{ first: DIRECTOR_KEY, second: 'drums' }], everyone)
  expect(other.map(item => item.personId)).toEqual(['dir', 'pedro'])
})

test('a forbidden turn is still consumed so the sequence goes on to the next person', () => {
  const drums = plan({ roleId: 'drums', roleName: 'Batería', habitualIds: [], sequences: [{ weekday: SHARED_WEEKDAY, memberIds: ['dir', 'pedro'], nextPersonId: 'dir' }] })
  const restrictions = [{ first: DIRECTOR_KEY, second: 'drums' }]
  const out = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }, { date: '2026-11-08', directorId: 'dir' }], [drums], restrictions, everyone)
  expect(out.map(([item]) => [item.personId, item.pending])).toEqual([[null, 'COMBINATION'], ['pedro', null]])
})

test('services are generated in the order given, each taking the next turn', () => {
  const out = generateAssignments(dates.map(date => ({ date, directorId: 'dir' })), [plan()], [], everyone)
  expect(out.map(([item]) => item.personId)).toEqual(['luis', 'pedro', 'juan', 'luis'])
})

test('personFits applies the church restrictions to the roles the person already has, the director included', () => {
  const restrictions = [{ first: DIRECTOR_KEY, second: 'drums' }, { first: 'guitar', second: 'piano' }]
  expect(personFits(restrictions, ['piano'], 'guitar', false)).toBe(false)
  expect(personFits(restrictions, ['piano'], 'voices', false)).toBe(true)
  expect(personFits(restrictions, [], 'drums', true)).toBe(false)
  expect(personFits(restrictions, [], 'drums', false)).toBe(true)
})

test('the participation body only says whether the team takes turns, never a church', () => {
  expect(participationBody.safeParse({ takeTurns: true }).success).toBe(true)
  expect(participationBody.safeParse({ takeTurns: true, churchId: 'x' }).success).toBe(false)
  expect(participationBody.safeParse({}).success).toBe(false)
})

test('a team goes complete to every service, or one person per service in turn; one person is always assigned', () => {
  const assigned = (plan: RolePlan) => generateAssignments(dates.map(date => ({ date, directorId: 'dir' })), [plan], [], everyone).map(rows => rows.map(row => row.personId))
  expect(assigned(teamPlan('voices', 'Voces', ['ana', 'luis'], false, null))).toEqual(dates.map(() => ['ana', 'luis']))
  expect(assigned(teamPlan('drums', 'Batería', ['juan', 'pedro'], true, null))).toEqual([['juan'], ['pedro'], ['juan'], ['pedro']])
  expect(assigned(teamPlan('drums', 'Batería', ['juan', 'pedro'], true, 'pedro'))[0]).toEqual(['pedro'])
  expect(assigned(teamPlan('bass', 'Bajo', ['juan'], true, null))).toEqual(dates.map(() => ['juan']))
  expect(assigned(teamPlan('bass', 'Bajo', [], false, null))).toEqual(dates.map(() => []))
})

// Friday is 5 and Sunday is 0. People with no entry (or an empty one) can go any day.
const drummers = { ana: [5], beto: [0] }

test('a turn skips whoever cannot go that day and the cursor keeps following the whole team', () => {
  const drums = teamPlan('drums', 'Batería', ['ana', 'beto', 'carla'], true, null, drummers)
  expect(dates.map(date => takeTurn(drums, date, everyone))).toEqual(['ana', 'beto', 'carla', 'beto'])
})

test('a turn nobody can take that day stays empty and does not move the cursor', () => {
  const drums = teamPlan('drums', 'Batería', ['ana', 'beto'], true, 'ana', { ana: [5], beto: [5] })
  expect(takeTurn(drums, '2026-11-08', everyone)).toBeNull()
  expect(drums.sequences[0].nextPersonId).toBe('ana')
})

test('when everybody goes, only those who can that day are proposed', () => {
  const voices = teamPlan('voices', 'Voces', ['ana', 'luis'], false, null, { ana: [0] })
  const [friday, sunday] = generateAssignments([{ date: '2026-11-06', directorId: 'dir' }, { date: '2026-11-08', directorId: 'dir' }], [voices], [], everyone)
  expect([friday, sunday].map(rows => rows.map(row => row.personId))).toEqual([['luis'], ['ana', 'luis']])
})

test('an empty list means the person can go any day', () => {
  const voices = teamPlan('voices', 'Voces', ['ana', 'luis'], false, null, { ana: [] })
  expect(generateAssignments([{ date: '2026-11-06', directorId: 'dir' }], [voices], [], everyone)[0].map(row => row.personId)).toEqual(['ana', 'luis'])
})

test('a preview follows the same days', () => {
  const drums = teamPlan('drums', 'Batería', ['ana', 'beto', 'carla'], true, null, drummers)
  expect(previewTurns(drums, dates, everyone).map(turn => turn.personId)).toEqual(['ana', 'beto', 'carla', 'beto'])
})
