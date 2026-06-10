import Razorpay from 'razorpay'
import { NextRequest, NextResponse } from 'next/server'
import { rooms } from '@/data/rooms'

const EUR_TO_INR = 90

export async function POST(req: NextRequest) {
  try {
    const { currency = 'INR', booking_meta } = await req.json()
    const { room_id, check_in, check_out, room_name, guest_email } = booking_meta ?? {}

    if (!room_id || !check_in || !check_out) {
      return NextResponse.json({ error: 'Missing booking details' }, { status: 400 })
    }

    // Server-side date validation (BUG-01)
    const checkinMs = new Date(check_in).getTime()
    const checkoutMs = new Date(check_out).getTime()
    const nights = Math.round((checkoutMs - checkinMs) / (1000 * 60 * 60 * 24))
    if (!isFinite(nights) || nights < 1) {
      return NextResponse.json({ error: 'Invalid dates: check-out must be at least one day after check-in' }, { status: 400 })
    }

    // Server-side price calculation — never trust client-supplied amount (SEC-02)
    const room = rooms.find(r => r.id === String(room_id))
    if (!room) {
      return NextResponse.json({ error: 'Invalid room' }, { status: 400 })
    }
    const amountPaise = Math.round(room.price_per_night * nights * EUR_TO_INR * 100)

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID!,
      key_secret: process.env.RAZORPAY_KEY_SECRET!,
    })

    const order = await razorpay.orders.create({
      amount: amountPaise,
      currency,
      notes: { room_id: String(room_id), room_name, guest_email, check_in, check_out },
    })

    return NextResponse.json({ order_id: order.id, amount: order.amount, currency: order.currency })
  } catch (err) {
    console.error('Razorpay create-order error:', err)
    return NextResponse.json({ error: 'Failed to create payment order' }, { status: 500 })
  }
}
