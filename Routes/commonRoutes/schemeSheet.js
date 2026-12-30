import express from 'express';

const schemeSheetRoute = express.Router();

schemeSheetRoute.get('/schemes', async (req, res) => {
  try {
    res.json({ message: 'Scheme data endpoint', data: [] });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error', error: error.message });
  }
});

export default schemeSheetRoute;
