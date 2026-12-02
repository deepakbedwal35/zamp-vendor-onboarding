// Samples controller: serves the demo scenarios and their PDFs.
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
    getFile: (req, res) => {
      const { path, filename } = getSamplePdfPath(config, String(req.params.key));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.sendFile(path);
    },
  };
}
