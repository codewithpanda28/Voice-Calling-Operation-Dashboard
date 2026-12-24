'use strict';

const serverless = require('serverless-http');
const { createRequestHandler } = require('../../server');

const handler = serverless(createRequestHandler(), {
  binary: ['application/zip'],
});

module.exports.handler = handler;
