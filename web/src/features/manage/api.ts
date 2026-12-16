import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '../../shared/lib/supabase'

export type BookingView = {
  id: string
  status: 'booked' | 'completed' | 'no_show' | 'cancelled'
  starts_at: string
  ends_at: string
  price: number
  service_name_ru: string
  service_name_kz: string
  employee_name: string
  client_name: string
  can_cancel: boolean
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function useBooking(token: string) {
  return useQuery({
    queryKey: ['booking', token],
    enabled: supabase !== null && UUID.test(token),
    queryFn: async (): Promise<BookingView | null> => {
      const { data, error } = await supabase!.rpc('get_booking_by_token', { p_token: token })
      if (error) throw error
      return data
    },
  })
}

export function useCancelBooking(token: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<BookingView> => {
      const { data, error } = await supabase!.rpc('cancel_booking', { p_token: token })
      if (error) throw new Error(error.message)
      return data
    },
    onSuccess: (data) => {
      qc.setQueryData(['booking', token], data)
      qc.invalidateQueries({ queryKey: ['slots'] })
      qc.invalidateQueries({ queryKey: ['dates'] })
    },
  })
}

export const isValidToken = (token: string) => UUID.test(token)
