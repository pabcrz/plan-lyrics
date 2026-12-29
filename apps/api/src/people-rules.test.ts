import { describe, expect, test } from 'vitest'
import { findSameAfterEdit, findSamePerson, newPersonBody, nameKey, personPatch, personRolesBody, rolesAfter } from './people-rules.js'

describe('nameKey', () => {
  test('ignores case, accents and extra spaces', () => {
    expect(nameKey('  JUAN  Pérez   Rodríguez ')).toBe(nameKey('juan perez rodriguez'))
    expect(nameKey('Sofía')).not.toBe(nameKey('Sofia Torres'))
  })
})

describe('findSamePerson', () => {
  const people = [{ id: 'a', name: 'Pablo Cruz', email: 'pablo@example.com' }, { id: 'b', name: 'Ana Ramírez', email: null }]
  test('the same e-mail is the same person, whatever the name', () => {
    expect(findSamePerson(people, { name: 'P. Cruz', email: 'PABLO@example.com' })?.id).toBe('a')
  })
  test('the same name with two different e-mails are two people', () => {
    expect(findSamePerson(people, { name: 'pablo cruz', email: 'otro@example.com' })).toBeUndefined()
  })
  test('the same name is the same person when an e-mail is missing on either side', () => {
    expect(findSamePerson(people, { name: 'Pablo Cruz' })?.id).toBe('a')
    expect(findSamePerson(people, { name: 'ana ramirez', email: 'ana@example.com' })?.id).toBe('b')
  })
  test('can skip one person', () => {
    expect(findSamePerson(people, { name: 'Pablo Cruz' }, 'a')).toBeUndefined()
  })
})

describe('findSameAfterEdit', () => {
  const people = [{ id: 'a', name: 'Pablo Cruz', email: 'pablo@example.com' }, { id: 'b', name: 'Pablo Cruz', email: 'otro@example.com' }, { id: 'c', name: 'Ana Ramírez', email: null }]
  test('compares only what changes: a phone-only edit, or the same values, never collides', () => {
    expect(findSameAfterEdit(people, people[0]!, { })).toBeUndefined()
    expect(findSameAfterEdit(people, people[0]!, { name: 'PABLO CRUZ', email: 'PABLO@example.com' })).toBeUndefined()
  })
  test('a new e-mail that another person has collides', () => {
    expect(findSameAfterEdit(people, people[0]!, { email: 'otro@example.com' })?.id).toBe('b')
  })
  test('a new name collides with the same name when the e-mails do not tell them apart', () => {
    expect(findSameAfterEdit(people, people[2]!, { name: 'pablo cruz' })?.id).toBe('a')
    expect(findSameAfterEdit([...people, { id: 'd', name: 'Luis Soto', email: 'luis@example.com' }], people[1]!, { name: 'Luis Soto' })).toBeUndefined()
  })
})

describe('newPersonBody', () => {
  test('trims and collapses the name; phone is optional and blank means none', () => {
    expect(newPersonBody.parse({ name: '  Juan   Pérez ' })).toEqual({ name: 'Juan Pérez' })
    expect(newPersonBody.parse({ name: 'Juan Pérez', phone: ' ' })).toEqual({ name: 'Juan Pérez', phone: null })
    expect(newPersonBody.parse({ name: 'Juan Pérez', phone: '+525512345678' }).phone).toBe('+525512345678')
  })
  test('rejects an empty name, a bad phone and unknown fields such as the church', () => {
    expect(newPersonBody.safeParse({ name: ' ' }).success).toBe(false)
    for (const phone of ['abc', '5512345678', '+52 55 1234 5678', '+5255123456', '+52551234567890']) expect(newPersonBody.safeParse({ name: 'Ana', phone }).success).toBe(false)
    expect(newPersonBody.safeParse({ name: 'Ana', churchId: 'church-b' }).success).toBe(false)
    expect(newPersonBody.safeParse({ name: 'Ana', userId: 'x' }).success).toBe(false)
  })
})

describe('personPatch', () => {
  test('requires at least one personal field', () => {
    expect(personPatch.safeParse({}).success).toBe(false)
    expect(personPatch.safeParse({ phone: null }).success).toBe(true)
    expect(personPatch.safeParse({ name: 'Ana Ramírez', roles: ['x'] }).success).toBe(false)
  })
})

describe('roles', () => {
  test('a new person and a patch accept the two role flags and nothing else new', () => {
    expect(newPersonBody.parse({ name: 'Ana', canPreach: true })).toEqual({ name: 'Ana', canPreach: true })
    expect(personPatch.parse({ canDirect: false })).toEqual({ canDirect: false })
    expect(personPatch.safeParse({}).success).toBe(false)
    expect(personPatch.safeParse({ canDirect: 'yes' }).success).toBe(false)
    expect(personPatch.safeParse({ canDirect: true, admin: true }).success).toBe(false)
  })
})

describe('person email', () => {
  test('is optional, lowercased, and empty means no email', () => {
    expect(newPersonBody.parse({ name: 'Ana Ramírez', email: ' Ana@Example.com ' }).email).toBe('ana@example.com')
    expect(newPersonBody.parse({ name: 'Ana Ramírez', email: '  ' }).email).toBeNull()
    expect(personPatch.parse({ email: null }).email).toBeNull()
    expect(newPersonBody.safeParse({ name: 'Ana Ramírez', email: 'no-es-correo' }).success).toBe(false)
  })
})

describe('person roles', () => {
  test('is a list of distinct role ids; empty means no roles', () => {
    expect(personRolesBody.parse({ roleIds: ['a', 'b'] }).roleIds).toEqual(['a', 'b'])
    expect(personRolesBody.parse({ roleIds: [] }).roleIds).toEqual([])
    expect(personRolesBody.safeParse({ roleIds: ['a', 'a'] }).success).toBe(false)
    expect(personRolesBody.safeParse({ roleIds: ['a'], churchId: 'x' }).success).toBe(false)
    expect(personRolesBody.safeParse({}).success).toBe(false)
  })

  test('a change adds and removes over what is stored now; the whole list replaces it', () => {
    expect(rolesAfter(['a', 'b'], personRolesBody.parse({ add: ['c', 'a'], remove: ['b', 'gone'] }))).toEqual(['a', 'c'])
    expect(rolesAfter(['a', 'b'], personRolesBody.parse({ roleIds: ['c'] }))).toEqual(['c'])
  })
})
