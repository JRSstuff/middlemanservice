/**
 * SAFU (Secure Asset Fund for Users) Database Types
 * Aligned with supabase/safu_complete_schema.sql
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type DealStatus =
  | 'CREATED'
  | 'PAYMENT_SUBMITTED'
  | 'PAYMENT_REJECTED'
  | 'FUNDED'
  | 'HELD'
  | 'DELIVERED'
  | 'CONFIRMED'
  | 'PAYOUT_PENDING'
  | 'RELEASED'
  | 'DISPUTED'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'EXPIRED';

export type UserRole = 'buyer' | 'seller' | 'staff' | 'admin';

export type ProofType = 'photo' | 'file' | 'tracking_number' | 'notes';

export type VideoKind =
  | 'seller_proof'
  | 'packing'
  | 'unboxing'
  | 'return'
  | 'buyer_inspection';

export type DisputeStatus =
  | 'open'
  | 'negotiating'
  | 'awaiting_staff'
  | 'under_review'
  | 'resolved_buyer'
  | 'resolved_seller'
  | 'resolved';

export type ReviewOutcome =
  | 'discount'
  | 'reject_claim'
  | 'return_ordered'
  | 'full_refund'
  | 'restocking_settlement';

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          email: string;
          display_name: string;
          avatar_url: string | null;
          phone: string | null;
          role: UserRole;
          age_verified_at?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          email: string;
          display_name: string;
          avatar_url?: string | null;
          phone?: string | null;
          role?: UserRole;
          age_verified_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          display_name?: string;
          avatar_url?: string | null;
          phone?: string | null;
          role?: UserRole;
          age_verified_at?: string | null;
          updated_at?: string;
        };
      };
      safu_settings: {
        Row: {
          id: boolean;
          service_fee_bps: number;
          discount_cap_bps: number;
          minor_credit_cap_bps: number;
          unbox_window_hours: number;
          warranty_window_days: number;
          updated_at: string;
        };
        Insert: {
          id?: boolean;
          service_fee_bps?: number;
          discount_cap_bps?: number;
          minor_credit_cap_bps?: number;
          unbox_window_hours?: number;
          warranty_window_days?: number;
          updated_at?: string;
        };
        Update: {
          discount_cap_bps?: number;
          minor_credit_cap_bps?: number;
          updated_at?: string;
        };
      };
      listings: {
        Row: {
          id: string;
          seller_id: string;
          title: string;
          brand: string;
          model: string;
          condition: 'new' | 'like_new' | 'used';
          description: string | null;
          price_centavos: number;
          price_currency: string;
          serial_number: string | null;
          disclosure: string | null;
          status: 'draft' | 'pending_review' | 'active' | 'sold' | 'withdrawn' | 'rejected';
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          seller_id: string;
          title: string;
          brand: string;
          model?: string;
          condition?: 'new' | 'like_new' | 'used';
          description?: string | null;
          price_centavos: number;
          price_currency?: string;
          serial_number?: string | null;
          disclosure?: string | null;
          status?: 'draft' | 'pending_review' | 'active' | 'sold' | 'withdrawn' | 'rejected';
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          title?: string;
          brand?: string;
          model?: string;
          condition?: 'new' | 'like_new' | 'used';
          description?: string | null;
          price_centavos?: number;
          serial_number?: string | null;
          disclosure?: string | null;
          status?: 'draft' | 'pending_review' | 'active' | 'sold' | 'withdrawn' | 'rejected';
          updated_at?: string;
        };
      };
      deals: {
        Row: {
          id: string;
          listing_id?: string | null;
          buyer_id: string;
          seller_id: string;
          title: string;
          description: string | null;
          terms: string;
          status: DealStatus;
          price_amount: number; // integer centavos
          price_currency: string;
          service_fee_amount: number; // integer centavos (locked 2.5%)
          insured?: boolean;
          payment_provider_ref: string | null;
          payment_session_id: string | null;
          payment_ref?: string | null;
          payout_ref?: string | null;
          waybill_number?: string | null;
          waybill_uploaded_at?: string | null;
          expires_at: string | null;
          paid_at?: string | null;
          ship_by_at?: string | null;
          delivered_at: string | null;
          received_at?: string | null;
          hardware_warranty_eligible?: boolean;
          unbox_by_at?: string | null;
          warranty_ends_at?: string | null;
          confirmed_at: string | null;
          buyer_refund_centavos?: number | null;
          seller_release_centavos?: number | null;
          closed_at?: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          listing_id?: string | null;
          buyer_id: string;
          seller_id: string;
          title: string;
          description?: string | null;
          terms: string;
          status?: DealStatus;
          price_amount: number;
          price_currency?: string;
          service_fee_amount?: number;
          insured?: boolean;
          payment_provider_ref?: string | null;
          payment_session_id?: string | null;
          payment_ref?: string | null;
          payout_ref?: string | null;
          waybill_number?: string | null;
          waybill_uploaded_at?: string | null;
          expires_at?: string | null;
          paid_at?: string | null;
          ship_by_at?: string | null;
          delivered_at?: string | null;
          received_at?: string | null;
          hardware_warranty_eligible?: boolean;
          unbox_by_at?: string | null;
          warranty_ends_at?: string | null;
          confirmed_at?: string | null;
          buyer_refund_centavos?: number | null;
          seller_release_centavos?: number | null;
          closed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          listing_id?: string | null;
          buyer_id?: string;
          seller_id?: string;
          title?: string;
          description?: string | null;
          terms?: string;
          status?: DealStatus;
          price_amount?: number;
          price_currency?: string;
          service_fee_amount?: number;
          insured?: boolean;
          payment_provider_ref?: string | null;
          payment_session_id?: string | null;
          payment_ref?: string | null;
          payout_ref?: string | null;
          waybill_number?: string | null;
          waybill_uploaded_at?: string | null;
          expires_at?: string | null;
          paid_at?: string | null;
          ship_by_at?: string | null;
          delivered_at?: string | null;
          received_at?: string | null;
          hardware_warranty_eligible?: boolean;
          unbox_by_at?: string | null;
          warranty_ends_at?: string | null;
          confirmed_at?: string | null;
          buyer_refund_centavos?: number | null;
          seller_release_centavos?: number | null;
          closed_at?: string | null;
          updated_at?: string;
        };
      };
      payments: {
        Row: {
          id: string;
          deal_id: string;
          direction: 'in' | 'out' | 'refund';
          amount_centavos: number;
          currency: string;
          reference_number: string;
          proof_path: string | null;
          status: 'submitted' | 'verified' | 'rejected' | 'completed';
          submitted_by: string | null;
          reviewed_by: string | null;
          second_approver_id: string | null;
          reviewed_at: string | null;
          reject_reason: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          deal_id: string;
          direction: 'in' | 'out' | 'refund';
          amount_centavos: number;
          currency?: string;
          reference_number: string;
          proof_path?: string | null;
          status?: 'submitted' | 'verified' | 'rejected' | 'completed';
          submitted_by?: string | null;
          reviewed_by?: string | null;
          second_approver_id?: string | null;
          reviewed_at?: string | null;
          reject_reason?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          status?: 'submitted' | 'verified' | 'rejected' | 'completed';
          reviewed_by?: string | null;
          second_approver_id?: string | null;
          reviewed_at?: string | null;
          reject_reason?: string | null;
          metadata?: Json;
        };
      };
      payment_events: {
        Row: {
          id: string;
          deal_id: string | null;
          idempotency_key: string;
          event_type: string;
          actor_id: string | null;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          deal_id?: string | null;
          idempotency_key: string;
          event_type: string;
          actor_id?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Update: never;
      };
      seller_payout_methods: {
        Row: {
          id: string;
          seller_id: string;
          account_name: string;
          institution: string;
          account_number: string;
          qr_image_path: string | null;
          is_default: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          seller_id: string;
          account_name: string;
          institution: string;
          account_number: string;
          qr_image_path?: string | null;
          is_default?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          account_name?: string;
          institution?: string;
          account_number?: string;
          qr_image_path?: string | null;
          is_default?: boolean;
          updated_at?: string;
        };
      };
      staff_actions: {
        Row: {
          id: string;
          staff_id: string;
          action: string;
          target_deal_id: string | null;
          payment_id: string | null;
          metadata: Json;
          ip_address: string | null;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          staff_id: string;
          action: string;
          target_deal_id?: string | null;
          payment_id?: string | null;
          metadata?: Json;
          ip_address?: string | null;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: never;
      };
      deal_timeline: {
        Row: {
          id: string;
          deal_id: string;
          actor_id: string | null;
          from_status: DealStatus | null;
          to_status: DealStatus;
          action: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          deal_id: string;
          actor_id?: string | null;
          from_status?: DealStatus | null;
          to_status: DealStatus;
          action: string;
          note?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          deal_id?: string;
          actor_id?: string | null;
          from_status?: DealStatus | null;
          to_status?: DealStatus;
          action?: string;
          note?: string | null;
        };
      };
      delivery_proofs: {
        Row: {
          id: string;
          deal_id: string;
          seller_id: string;
          proof_type: ProofType;
          file_path: string | null;
          tracking_number: string | null;
          carrier: string | null;
          notes: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          deal_id: string;
          seller_id: string;
          proof_type: ProofType;
          file_path?: string | null;
          tracking_number?: string | null;
          carrier?: string | null;
          notes?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          file_path?: string | null;
          tracking_number?: string | null;
          carrier?: string | null;
          notes?: string | null;
        };
      };
      videos: {
        Row: {
          id: string;
          deal_id: string;
          uploader_id: string;
          kind: VideoKind;
          storage_path: string;
          mime_type: 'video/mp4' | 'video/webm';
          size_bytes: number;
          fingerprint_sha256: string;
          challenge_code: string | null;
          code_issued_at: string | null;
          uploaded_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id?: string;
          deal_id: string;
          uploader_id: string;
          kind: VideoKind;
          storage_path: string;
          mime_type: 'video/mp4' | 'video/webm';
          size_bytes: number;
          fingerprint_sha256: string;
          challenge_code?: string | null;
          code_issued_at?: string | null;
          uploaded_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          deleted_at?: string | null;
        };
      };
      video_challenges: {
        Row: {
          id: string;
          deal_id: string;
          user_id: string;
          code: string;
          issued_at: string;
          expires_at: string;
          consumed_at: string | null;
        };
        Insert: {
          id?: string;
          deal_id: string;
          user_id: string;
          code: string;
          issued_at?: string;
          expires_at?: string;
          consumed_at?: string | null;
        };
        Update: {
          consumed_at?: string | null;
        };
      };
      disputes: {
        Row: {
          id: string;
          deal_id: string;
          raised_by: string;
          issue_type?: string;
          reason: string;
          report_day?: number;
          buyer_offer_bps?: number | null;
          seller_counter_bps?: number | null;
          agreed_bps?: number | null;
          negotiation_status?: string;
          escalation_reason?: string | null;
          respond_by?: string | null;
          status: DisputeStatus;
          resolution_notes: string | null;
          resolved_by: string | null;
          created_at: string;
          resolved_at: string | null;
        };
        Insert: {
          id?: string;
          deal_id: string;
          raised_by: string;
          issue_type?: string;
          reason: string;
          report_day?: number;
          buyer_offer_bps?: number | null;
          seller_counter_bps?: number | null;
          agreed_bps?: number | null;
          negotiation_status?: string;
          escalation_reason?: string | null;
          respond_by?: string | null;
          status?: DisputeStatus;
          resolution_notes?: string | null;
          resolved_by?: string | null;
          created_at?: string;
          resolved_at?: string | null;
        };
        Update: {
          status?: DisputeStatus;
          buyer_offer_bps?: number | null;
          seller_counter_bps?: number | null;
          agreed_bps?: number | null;
          negotiation_status?: string;
          escalation_reason?: string | null;
          respond_by?: string | null;
          resolution_notes?: string | null;
          resolved_by?: string | null;
          resolved_at?: string | null;
        };
      };
      dispute_reviews: {
        Row: {
          id: string;
          dispute_id: string;
          proposed_by: string;
          proposed_outcome: ReviewOutcome;
          proposed_discount_bps: number | null;
          proposed_minor_cosmetic: boolean;
          proposed_notes: string | null;
          proposed_at: string;
          approved_by: string | null;
          approval_decision: 'approved' | 'rejected' | null;
          approved_at: string | null;
          approval_notes: string | null;
          applied_at: string | null;
        };
        Insert: {
          id?: string;
          dispute_id: string;
          proposed_by: string;
          proposed_outcome: ReviewOutcome;
          proposed_discount_bps?: number | null;
          proposed_minor_cosmetic?: boolean;
          proposed_notes?: string | null;
          proposed_at?: string;
        };
        Update: {
          approved_by?: string | null;
          approval_decision?: 'approved' | 'rejected' | null;
          approved_at?: string | null;
          approval_notes?: string | null;
          applied_at?: string | null;
        };
      };
      notifications: {
        Row: {
          id: string;
          user_id: string;
          deal_id: string | null;
          type: string;
          title: string;
          body: string;
          read: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          deal_id?: string | null;
          type: string;
          title: string;
          body: string;
          read?: boolean;
          created_at?: string;
        };
        Update: {
          read?: boolean;
        };
      };
    };
    Functions: {
      transition_deal: {
        Args: {
          p_deal_id: string;
          p_target_status: DealStatus;
          p_action: string;
          p_note?: string | null;
          p_metadata?: Json;
        };
        Returns: Json;
      };
      confirm_deal_receipt: {
        Args: {
          p_deal_id: string;
          p_verified_at?: string | null;
          p_verification_note?: string | null;
        };
        Returns: string;
      };
      propose_review: {
        Args: {
          p_dispute_id: string;
          p_outcome: ReviewOutcome;
          p_discount_bps?: number | null;
          p_minor_cosmetic?: boolean;
          p_notes?: string | null;
        };
        Returns: string;
      };
      approve_review: {
        Args: {
          p_review_id: string;
          p_approve: boolean;
          p_notes?: string | null;
        };
        Returns: void;
      };
      auto_release_expired_deals: {
        Args: Record<string, never>;
        Returns: number;
      };
    };
  };
}
