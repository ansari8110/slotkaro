import type { Kind, WeekHours } from './types'

const day: [number, number][] = [[10 * 60, 20 * 60]]
const clinicDay: [number, number][] = [
  [9 * 60, 13 * 60],
  [17 * 60, 20 * 60],
]

export interface Template {
  label: string
  hours: WeekHours
  staffTitle: string
  services: { name: string; category: string; duration: number; price: number }[]
}

/** Starting point for a new business, so nobody faces an empty setup screen. */
export const templates: Record<Kind, Template> = {
  salon: {
    label: 'Salon or spa',
    hours: [day, [], day, day, day, day, day],
    staffTitle: 'Stylist',
    services: [
      { name: 'Haircut', category: 'Hair', duration: 45, price: 400 },
      { name: 'Hair colour', category: 'Hair', duration: 120, price: 2500 },
      { name: 'Facial', category: 'Skin', duration: 60, price: 1200 },
      { name: 'Manicure and pedicure', category: 'Nails', duration: 75, price: 900 },
    ],
  },
  clinic: {
    label: 'Clinic or doctor',
    hours: [[], clinicDay, clinicDay, clinicDay, clinicDay, clinicDay, clinicDay],
    staffTitle: 'Doctor',
    services: [
      { name: 'New consultation', category: 'Consultation', duration: 30, price: 600 },
      { name: 'Follow-up visit', category: 'Consultation', duration: 15, price: 300 },
      { name: 'Health check-up', category: 'Check-up', duration: 45, price: 1500 },
    ],
  },
  tutor: {
    label: 'Tutor or coach',
    hours: [[], day, day, day, day, day, day],
    staffTitle: 'Teacher',
    services: [
      { name: 'Trial class', category: 'Classes', duration: 30, price: 0 },
      { name: 'One-to-one class', category: 'Classes', duration: 60, price: 500 },
    ],
  },
  other: {
    label: 'Something else',
    hours: [[], day, day, day, day, day, day],
    staffTitle: 'Team member',
    services: [{ name: 'Appointment', category: 'General', duration: 30, price: 500 }],
  },
}
