import { okEnvelope } from '@axiom/contracts';

export function createAuthController(authService) {
  return {
    register: async (req, res) => {
      const data = await authService.register(req.validatedBody);
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    login: async (req, res) => {
      const data = await authService.login(req.validatedBody);
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    refresh: async (req, res) => {
      const data = await authService.refresh(req.validatedBody);
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    logout: async (req, res) => {
      const data = await authService.logout({ auth: req.auth, ...req.validatedBody });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    logoutAll: async (req, res) => {
      const data = await authService.logoutAll({ auth: req.auth });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    me: async (req, res) => {
      const data = await authService.getMe({ auth: req.auth });
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    requestEmailVerification: async (req, res) => {
      const data = await authService.requestEmailVerification({
        auth: req.auth,
        requestId: req.requestId,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    confirmEmailVerification: async (req, res) => {
      const data = await authService.confirmEmailVerification(req.validatedBody);
      res.status(200).json(okEnvelope(data, req.requestId));
    },
    requestPasswordReset: async (req, res) => {
      const data = await authService.requestPasswordReset({
        ...req.validatedBody,
        requestId: req.requestId,
      });
      res.status(201).json(okEnvelope(data, req.requestId));
    },
    confirmPasswordReset: async (req, res) => {
      const data = await authService.confirmPasswordReset(req.validatedBody);
      res.status(200).json(okEnvelope(data, req.requestId));
    },
  };
}
