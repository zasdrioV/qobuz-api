import { createApp } from '../src/router.js';

// Instantiate once per warm Vercel serverless container so credential health
// and extracted bundle secrets stay cached across invocations.
const app = createApp();

export default {
  async fetch(request) {
    return app.handleRequest(request);
  },
};
