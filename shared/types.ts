/** Opening windows for each weekday, Sunday first. Minutes from midnight. An empty list means closed. */
export type WeekHours = [number, number][][]

export type Status = 'confirmed' | 'done' | 'no_show' | 'cancelled'
export type Kind = 'salon' | 'clinic' | 'tutor' | 'other'

export interface Business {
  id: string
  slug: string
  name: string
  kind: Kind
  phone: string
  address: string
  about: string
  accent: string
  tz: string
  currency: string
  country_code: string
  hours: WeekHours
  slot_step: number
  min_notice: number
  max_days: number
  cancel_hours: number
  buffer: number
  is_demo: boolean
}

export interface Service {
  id: string
  name: string
  category: string
  duration: number
  price: number
  active: number
}

export interface Staff {
  id: string
  name: string
  title: string
  /** null means the person follows the business hours. */
  hours: WeekHours | null
  active: number
  service_ids: string[]
}

export interface TimeOff {
  id: string
  staff_id: string | null
  date_from: string
  date_to: string
  start_min: number
  end_min: number
  reason: string
}

export interface Booking {
  id: string
  code: string
  service_id: string
  service_name: string
  staff_id: string
  staff_name: string
  customer_id: string
  cust_name: string
  cust_phone: string
  cust_email: string
  price: number
  date: string
  start_min: number
  end_min: number
  start_utc: number
  status: Status
  source: string
  note: string
  token: string
  reminded_at: number | null
  created_at: number
}

export interface Customer {
  id: string
  name: string
  phone: string
  email: string
  notes: string
  visits: number
  no_shows: number
  spent: number
  last_date: string | null
}

/** Free start times for one day. `staff` holds everyone who is free at that time. */
export interface FreeSlot {
  start: number
  staff: string[]
}
