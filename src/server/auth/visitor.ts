import { wordsOf } from '../link/address.ts'

/**
 * Who a visitor counts as, by their IP address. A home or a phone has a whole /64 of IPv6 addresses to pick from, so
 * those count as one.
 */
export function visitorOf(ip: string): string {
  return wordsOf(ip)?.slice(0, 4).map(word => word.toString(16)).join(':') ?? ip
}
