'use strict';

const webhookEventRepo = require('../repositories/webhookEventRepo');
const paymentService = require('./paymentService');
const shipmentService = require('./shipmentService');
const clock = require('../utils/clock');

const HANDLERS = {
  payment: {
    'invoice.paid': paymentService.handleInvoicePaid,
    'invoice.expired': paymentService.handleInvoiceExpired,
    'payment.refunded': paymentService.handlePaymentRefunded,
  },
  shipping: {
    'shipment.created': shipmentService.handleCreated,
    'shipment.delivered': shipmentService.handleDelivered,
    'shipment.returned': shipmentService.handleReturned,
  },
};

/**
 * Process one provider webhook envelope { id, type, created, data }.
 * Returns 'processed' | 'duplicate' | 'ignored'.
 */
async function processEvent(source, envelope) {
  const receivedAt = clock.now();

  // Providers retry with the same event id; skip already processed webhooks.
  if (await webhookEventRepo.isProcessed(source, envelope.id)) {
    return 'duplicate';
  }

  const handler = (HANDLERS[source] || {})[envelope.type];
  const record = {
    source,
    eventId: envelope.id,
    eventType: envelope.type,
    payload: envelope,
    receivedAt,
  };

  if (!handler) {
    // Keep unknown event types for later inspection, but don't act on them.
    await webhookEventRepo.insert({ ...record, processedAt: null });
    return 'ignored';
  }
  try{
    await handler(envelope.data, receivedAt);
    await webhookEventRepo.insert({ ...record, processedAt: clock.now() });

  }catch(e){
    if(e.code==='23505') return 'duplicate';
    if(e.code==='P0001') return 'ignored';
    throw e;
  }
  return 'processed';
}

module.exports = { processEvent, HANDLERS };
