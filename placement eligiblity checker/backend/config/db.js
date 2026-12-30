const mongoose = require('mongoose');

const connectDB = async () => {
  // "localhost" sila system la connect aagathu, adhanala 127.0.0.1
  const uri = (process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/placement_db')
    .replace('//localhost:', '//127.0.0.1:');
  try {
    await mongoose.connect(uri);
    console.log('✅ MongoDB connected successfully');
  } catch (err) {
    console.log('❌ MongoDB connection failed:', err.message);
    console.log('MongoDB service start pannitu, "npm start" thirumba run pannunga.');
  }
};

module.exports = connectDB;
