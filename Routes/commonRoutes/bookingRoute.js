import express from 'express';
import { writeLimiter } from '../../middleware/rateLimiter.js';
import Booking from '../../models/Booking.js';
import ownRecords from '../../mixins/ownRecords.js';
import paginationMiddleware from '../../middleware/pagination.js';

const bookingRoute = express.Router();

bookingRoute.get('/bookings', paginationMiddleware, async (req, res) => {
  try {
    const { page, limit, skip } = req.pagination;
    const filter = ownRecords(req.user, 'createdBy');
    const bookings = await Booking.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);
    const total = await Booking.countDocuments(filter);
    res.json({ message: 'Bookings fetched', data: bookings, pagination: { page, limit, total } });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

bookingRoute.post('/bookings', writeLimiter, async (req, res) => {
  try {
    const booking = new Booking({ ...req.body, createdBy: req.user.userId });
    await booking.save();
    res.status(201).json({ message: 'Booking created', data: booking });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

bookingRoute.get('/bookings/:id', async (req, res) => {
  try {
    const booking = await Booking.findOne({ _id: req.params.id, ...ownRecords(req.user, 'createdBy') });
    if (!booking) return res.status(404).json({ message: 'Booking not found' });
    res.json({ data: booking });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

bookingRoute.patch('/bookings/:id/status', writeLimiter, async (req, res) => {
  try {
    const { status } = req.body;
    const booking = await Booking.findOneAndUpdate(
      { _id: req.params.id, ...ownRecords(req.user, 'createdBy') },
      { status, updatedAt: new Date() },
      { returnDocument: 'after', runValidators: true }
    );
    if (!booking) return res.status(404).json({ message: 'Booking not found' });
    res.json({ message: 'Booking updated', data: booking });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

export default bookingRoute;
