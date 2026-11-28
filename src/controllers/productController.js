'use strict';

const productRepo = require('../repositories/productRepo');

async function list(req, res) {
  const products = await productRepo.listAll();
  res.status(200).json(products);
}

module.exports = { list };
