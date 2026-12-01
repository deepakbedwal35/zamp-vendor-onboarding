// Samples controller: serves demo scenarios and PDFs via services/samples.js (used by routes/admin.js).
import { getSample, getSamplePdfPath, listSamples } from '../../services/samples.js';

/**
 * @typedef {import('express').Request} Request
 * @typedef {import('express').Response} Response
 * @typedef {import('../../types.js').AppDeps} AppDeps
 */

/** @param {AppDeps} deps */
export function samplesController({ config }) {
  return {
    /**
     * @param {Request} _req
     * @param {Response} res
     */
    list: (_req, res) => {
      res.json({ scenarios: listSamples(config) });
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    get: (req, res) => {
      res.json(getSample(config, String(req.params.key)));
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    getDocument: (req, res) => {
      const abs = getSamplePdfPath(config, String(req.params.key), String(req.params.docType), false);
      res.setHeader('Content-Type', 'application/pdf');
      res.sendFile(abs);
    },

    /**
     * @param {Request} req
     * @param {Response} res
     */
    getFollowupDocument: (req, res) => {
      const abs = getSamplePdfPath(config, String(req.params.key), String(req.params.docType), true);
      res.setHeader('Content-Type', 'application/pdf');
      res.sendFile(abs);
    },
  };
}
