import 'server-only';
import mongoose, { Schema, Document } from 'mongoose';

export interface IBackgroundJob extends Document {
  jobId: string;
  type: 'SHEETS_SYNC' | 'CONFIRMATION_EMAIL' | 'NOTIFICATION_EMAIL' | 'FEEDBACK_NOTIFICATION';
  payload: Schema.Types.Mixed;
  status: 'pending' | 'completed' | 'failed';
  attempts: number;
  maxRetries: number;
  lockedAt?: Date | null;
  lastError?: string;
}

const BackgroundJobSchema: Schema = new Schema(
  {
    jobId: { type: String, required: true, unique: true, index: true },
    type: {
      type: String,
      enum: ['SHEETS_SYNC', 'CONFIRMATION_EMAIL', 'NOTIFICATION_EMAIL', 'FEEDBACK_NOTIFICATION'],
      required: true,
    },
    payload: { type: Schema.Types.Mixed, required: true },
    status: { type: String, enum: ['pending', 'completed', 'failed'], default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
    lockedAt: { type: Date, default: null },
    lastError: { type: String },
  },
  { timestamps: true }
);

export default mongoose.models.BackgroundJob ||
  mongoose.model<IBackgroundJob>('BackgroundJob', BackgroundJobSchema);

