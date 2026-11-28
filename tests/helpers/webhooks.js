'use strict';

let counter = 0;

function envelope(type, data) {
  counter += 1;
  return {
    id: `evt_test_${Date.now()}_${counter}`,
    type,
    created: new Date().toISOString(),
    data,
  };
}

function token() {
  return process.env.WEBHOOK_CALLBACK_TOKEN;
}

module.exports = { envelope, token };
