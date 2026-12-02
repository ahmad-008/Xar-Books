import { Schema, Types, model, Model, models } from "mongoose";

export interface IReview {
    order: Types.ObjectId;
    seller: Types.ObjectId;
    buyer: Types.ObjectId;
    rating: number;
    comment: string;
}

const reviewSchema = new Schema<IReview>(
    {
        order: { type: Schema.Types.ObjectId, ref: "Order", required: true },
        seller: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
        buyer: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
        rating: { type: Number, required: true, min: 1, max: 5 },
        comment: { type: String, trim: true, maxlength: 500, default: "" },
    },
    { timestamps: true }
);

reviewSchema.index({ order: 1, seller: 1 }, { unique: true });

export const Review = (models.Review as Model<IReview> | undefined) ?? model<IReview>("Review", reviewSchema);
