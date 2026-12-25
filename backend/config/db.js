import mongoose from "mongoose";
import { env } from "./env.js";

const connectDB = async () => {
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10000
  });
  console.log("MongoDB connected successfully");
};

export default connectDB;