import express from 'express';

const stockSheetRoute = express.Router();

stockSheetRoute.get('/stock', async (req, res) => {
  try {
    res.json({ message: 'Stock data endpoint', data: [] });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

export default stockSheetRoute;
