import { authService } from '../services/auth.js';
import { created, noContent, ok } from '../utils/response.js';

export const authController = {
  register: async (req, res) => created(res, await authService.register(req.valid.body)),
  login: async (req, res) => ok(res, await authService.login(req.valid.body)),
  refresh: async (req, res) => ok(res, await authService.refresh(req.valid.body.refresh_token)),
  logout: async (req, res) => {
    await authService.logout(req.valid.body.refresh_token);
    noContent(res);
  },
  me: async (req, res) => ok(res, await authService.getProfile(req.user.id)),
  updateMe: async (req, res) => ok(res, await authService.updateProfile(req.user.id, req.valid.body)),
  changePassword: async (req, res) =>
    ok(res, await authService.changePassword(req.user.id, req.valid.body)),
};
