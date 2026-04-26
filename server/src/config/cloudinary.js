import { v2 as cloudinary } from 'cloudinary';
import { config } from './env.js';

let configured = false;

export function getCloudinary() {
  if (!configured) {
    cloudinary.config({
      cloud_name: config.cloudinaryCloudName,
      api_key: config.cloudinaryApiKey,
      api_secret: config.cloudinaryApiSecret,
    });
    configured = true;
  }
  return cloudinary;
}
