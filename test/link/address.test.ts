import { describe, expect, it } from 'vitest'
import { addressOf, isPublicIp } from '../../src/server/link/address.ts'

const own = ['hypersona.org', 'hypersona.eu']
const read = (text: string) => {
  const address = addressOf(text, own)
  return 'url' in address ? address.url.href : address.problem
}

describe('an address a person pastes', () => {
  it('is opened over https, however it was written', () => {
    expect(read('  https://school.example.org/agenda.ics?key=1#top ')).toBe('https://school.example.org/agenda.ics?key=1')
    expect(read('webcal://school.example.org/agenda.ics')).toBe('https://school.example.org/agenda.ics')
    expect(read('WEBCALS://school.example.org/a')).toBe('https://school.example.org/a')
    expect(read('http://school.example.org/a')).toBe('https://school.example.org/a')
    expect(read('school.example.org/a')).toBe('https://school.example.org/a')
    expect(read('https://school.example.org./a')).toBe('https://school.example.org/a')
    expect(read('https://münchen.example.org/a')).toBe('https://xn--mnchen-3ya.example.org/a')
  })

  it('is not a link when it is something else', () => {
    for (const text of ['', '   ', 'my calendar', 'agenda', 'https://', `https://school.example.org/${'a'.repeat(2_000)}`, 'BEGIN:VCALENDAR\r\nEND:VCALENDAR']) expect(read(text), text).toBe('not_a_link')
  })

  it('is refused when it is no ordinary public website', () => {
    for (const text of [
      'ftp://school.example.org/a', 'file:///etc/passwd', 'gopher://school.example.org/', 'data://text',
      'https://school.example.org:8443/a', 'https://name:word@school.example.org/a', 'https://name@school.example.org/',
      'https://127.0.0.1/', 'https://127.1/', 'https://2130706433/', 'https://0x7f000001/', 'https://0177.0.0.1/', 'https://169.254.169.254/latest', 'https://8.8.8.8/',
      'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://[2606:4700::1111]/',
      'https://printer.local/', 'https://router.home.arpa/', 'https://db.internal/', 'https://app.localhost/', 'https://app.localhost./', 'https://x.lan/', 'https://ⓛocalhost.localhost/',
    ]) expect(read(text), text).toBe('not_public')
  })

  it('is refused when it is this service itself', () => {
    for (const text of ['https://hypersona.org/a', 'https://app.hypersona.org/a', 'https://CALENDAR.Hypersona.EU/a', 'https://app.hypersona.org./a']) expect(read(text), text).toBe('not_public')
    expect(read('https://nothypersona.org/a')).toBe('https://nothypersona.org/a')
  })
})

describe('an IP address', () => {
  it('is public only when it is given out on the internet', () => {
    for (const ip of ['8.8.8.8', '100.63.0.1', '100.128.0.1', '172.15.0.1', '172.32.0.1', '192.0.1.1', '198.20.0.1', '2606:4700:4700::1111', '2a00:1450:400e::200e', '2001:4860::8888']) expect(isPublicIp(ip), ip).toBe(true)
    for (const ip of [
      '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.88.99.1', '192.168.1.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '255.255.255.255', '1.2.3.999',
      '::', '::1', '::ffff:8.8.8.8', '64:ff9b::a00:1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '2001:db8::1', '2001::1', '2002:a00:1::', '3fff::1',
      '', 'nonsense', '1.2.3', 'fe80::1%eth0', ':::',
    ]) expect(isPublicIp(ip), ip).toBe(false)
  })
})
