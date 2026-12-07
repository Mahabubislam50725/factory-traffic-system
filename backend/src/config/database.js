'use strict';

const mongoose = require('mongoose');

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri || uri.includes('<username>')) {
    throw new Error(
      'MONGODB_URI is not configured. Please edit backend/.env and replace the placeholder with your MongoDB Atlas connection string.'
    );
  }

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  console.log('[DB] Connected to MongoDB Atlas');
}

module.exports = { connectDB };
