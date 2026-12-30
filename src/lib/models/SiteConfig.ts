import 'server-only';
import mongoose, { Schema, Document } from 'mongoose';

export interface ISiteConfig extends Document {
  key: string;
  eventDate?: string;
  registrationDeadline?: string;
  updatedAt?: Date;
}

const SiteConfigSchema: Schema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    eventDate: { type: String, trim: true, default: '' },
    registrationDeadline: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

export default mongoose.models.SiteConfig ||
  mongoose.model<ISiteConfig>('SiteConfig', SiteConfigSchema);

