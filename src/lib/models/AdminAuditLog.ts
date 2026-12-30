import 'server-only';
import mongoose, { Schema, Document } from 'mongoose';

export interface IAdminAuditLog extends Document {
  action: 'reissue_payment_token' | 'correct_utr';
  orderId: string;
  actor: string;
  reason?: string;
  meta?: Schema.Types.Mixed;
  createdAt?: Date;
}

const AdminAuditLogSchema: Schema = new Schema(
  {
    action: {
      type: String,
      enum: ['reissue_payment_token', 'correct_utr'],
      required: true,
      index: true,
    },
    orderId: { type: String, required: true, index: true },
    actor: { type: String, required: true },
    reason: { type: String, trim: true, default: '' },
    meta: { type: Schema.Types.Mixed },
  },
  { timestamps: true }
);

export default mongoose.models.AdminAuditLog ||
  mongoose.model<IAdminAuditLog>('AdminAuditLog', AdminAuditLogSchema);

