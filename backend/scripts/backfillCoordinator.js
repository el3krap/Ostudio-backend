// backend/scripts/backfillCoordinator.js
require('dotenv').config();
const mongoose = require('mongoose');
const Project = require('../models/Project');

const COORDINATOR_ID = 'ضع_هنا_id_المنسق';

(async () => {
    await mongoose.connect(process.env.MONGO_URI);

    const result = await Project.updateMany(
        { $or: [{ assignedCoordinator: null }, { assignedCoordinator: { $exists: false } }] },
        { $set: { assignedCoordinator: COORDINATOR_ID } }
    );

    console.log('Updated:', result.modifiedCount);
    await mongoose.disconnect();
})();