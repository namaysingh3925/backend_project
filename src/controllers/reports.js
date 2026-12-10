import { reportsService } from '../services/reports.js';
import { ok } from '../utils/response.js';

export const reportsController = {
  gradebook: async (req, res) => ok(res, await reportsService.gradebook(req.user, req.course)),
  dashboard: async (req, res) => ok(res, await reportsService.dashboard(req.user)),
};
