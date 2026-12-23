import { createContext, useContext } from 'react'
import type { Booking, Business, Service, Staff, TimeOff } from '../../shared/types'

export interface Me {
  user: { name: string; email: string }
  business: Business
  services: Service[]
  staff: Staff[]
  time_off: TimeOff[]
  today: string
  mail: boolean
}

export interface Store extends Me {
  /** Fetches business, services, staff and leave again. */
  reload: () => Promise<void>
  /** Goes up whenever a booking changes, so open lists fetch again. */
  version: number
  bump: () => void
  openBooking: (b: Booking) => void
  newBooking: (start?: { staff?: string; date?: string; start?: number; name?: string; phone?: string }) => void
}

export const StoreContext = createContext<Store | null>(null)
export const useStore = () => useContext(StoreContext)!

export const statusText = { confirmed: 'Booked', done: 'Done', no_show: 'Missed', cancelled: 'Cancelled' } as const
