import express from 'express'
import { authenticateJWT } from '../../middleware/auth.js'
import { apiLimiter } from '../../middleware/rateLimiter.js';
import stockSheetRoute from './stockSheets.js';
import schemeSheetRoute from './schemeSheet.js';
import quotationRoute from './quotationRoute.js';
import pdfRoute from './pdfRoute.js';
import bookingRoute from './bookingRoute.js'
import leadRoute from './leadRoute.js';
import vehicleRoute from './vehicleRoute.js';
import testDriveRoute from './testDriveRoute.js';

const commonRoute = express.Router();
// Applied once here for all routers below. They are mounted without a path, so a
// router.use() inside any of them would run again for every router after it.
commonRoute.use(apiLimiter);
commonRoute.use(authenticateJWT);
commonRoute.use(stockSheetRoute);
commonRoute.use(schemeSheetRoute);
commonRoute.use(quotationRoute);
commonRoute.use(pdfRoute);
commonRoute.use(bookingRoute);
commonRoute.use(leadRoute);
commonRoute.use(vehicleRoute);
commonRoute.use(testDriveRoute);
export default commonRoute;
