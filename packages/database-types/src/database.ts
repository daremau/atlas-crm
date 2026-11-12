// GENERATED FILE. Do not edit by hand. Regenerate with `pnpm db:types` after every schema change.

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      activities: {
        Row: {
          actor_id: string | null;
          body: string | null;
          company_id: string | null;
          contact_id: string | null;
          created_at: string;
          deal_id: string | null;
          id: string;
          metadata: Json | null;
          occurred_at: string;
          organization_id: string;
          type: string;
        };
        Insert: {
          actor_id?: string | null;
          body?: string | null;
          company_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          deal_id?: string | null;
          id?: string;
          metadata?: Json | null;
          occurred_at?: string;
          organization_id: string;
          type: string;
        };
        Update: {
          actor_id?: string | null;
          body?: string | null;
          company_id?: string | null;
          contact_id?: string | null;
          created_at?: string;
          deal_id?: string | null;
          id?: string;
          metadata?: Json | null;
          occurred_at?: string;
          organization_id?: string;
          type?: string;
        };
        Relationships: [
          {
            foreignKeyName: "activities_company_fkey";
            columns: ["organization_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "activities_contact_fkey";
            columns: ["organization_id", "contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "activities_deal_fkey";
            columns: ["organization_id", "deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "activities_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_events: {
        Row: {
          action: string;
          actor_id: string | null;
          after_data: Json | null;
          before_data: Json | null;
          created_at: string;
          entity_id: string;
          entity_type: string;
          id: string;
          metadata: Json | null;
          organization_id: string;
        };
        Insert: {
          action: string;
          actor_id?: string | null;
          after_data?: Json | null;
          before_data?: Json | null;
          created_at?: string;
          entity_id: string;
          entity_type: string;
          id?: string;
          metadata?: Json | null;
          organization_id: string;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          after_data?: Json | null;
          before_data?: Json | null;
          created_at?: string;
          entity_id?: string;
          entity_type?: string;
          id?: string;
          metadata?: Json | null;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "audit_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      automation_executions: {
        Row: {
          completed_at: string | null;
          created_at: string;
          error: string | null;
          event_id: string;
          id: string;
          organization_id: string;
          rule_id: string;
          status: string;
        };
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          error?: string | null;
          event_id: string;
          id?: string;
          organization_id: string;
          rule_id: string;
          status?: string;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          error?: string | null;
          event_id?: string;
          id?: string;
          organization_id?: string;
          rule_id?: string;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "automation_executions_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "automation_executions_rule_fkey";
            columns: ["organization_id", "rule_id"];
            isOneToOne: false;
            referencedRelation: "automation_rules";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      automation_rules: {
        Row: {
          actions: NonNullable<Json>;
          conditions: NonNullable<Json>;
          created_at: string;
          created_by: string | null;
          enabled: boolean;
          id: string;
          name: string;
          organization_id: string;
          trigger_type: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          actions: NonNullable<Json>;
          conditions: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          enabled?: boolean;
          id?: string;
          name: string;
          organization_id: string;
          trigger_type?: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          actions?: NonNullable<Json>;
          conditions?: NonNullable<Json>;
          created_at?: string;
          created_by?: string | null;
          enabled?: boolean;
          id?: string;
          name?: string;
          organization_id?: string;
          trigger_type?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "automation_rules_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      companies: {
        Row: {
          archived_at: string | null;
          created_at: string;
          description: string | null;
          domain: string | null;
          id: string;
          industry: string | null;
          name: string;
          organization_id: string;
          owner_id: string | null;
          phone: string | null;
          updated_at: string;
          version: number;
          website: string | null;
        };
        Insert: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          domain?: string | null;
          id?: string;
          industry?: string | null;
          name: string;
          organization_id: string;
          owner_id?: string | null;
          phone?: string | null;
          updated_at?: string;
          version?: number;
          website?: string | null;
        };
        Update: {
          archived_at?: string | null;
          created_at?: string;
          description?: string | null;
          domain?: string | null;
          id?: string;
          industry?: string | null;
          name?: string;
          organization_id?: string;
          owner_id?: string | null;
          phone?: string | null;
          updated_at?: string;
          version?: number;
          website?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "companies_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "companies_owner_fkey";
            columns: ["organization_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["organization_id", "user_id"];
          },
        ];
      };
      contacts: {
        Row: {
          archived_at: string | null;
          company_id: string | null;
          created_at: string;
          email: string | null;
          first_name: string | null;
          full_name: string | null;
          id: string;
          job_title: string | null;
          last_name: string | null;
          normalized_email: string | null;
          notes: string | null;
          organization_id: string;
          owner_id: string | null;
          phone: string | null;
          updated_at: string;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          company_id?: string | null;
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          full_name?: never;
          id?: string;
          job_title?: string | null;
          last_name?: string | null;
          normalized_email?: never;
          notes?: string | null;
          organization_id: string;
          owner_id?: string | null;
          phone?: string | null;
          updated_at?: string;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          company_id?: string | null;
          created_at?: string;
          email?: string | null;
          first_name?: string | null;
          full_name?: never;
          id?: string;
          job_title?: string | null;
          last_name?: string | null;
          normalized_email?: never;
          notes?: string | null;
          organization_id?: string;
          owner_id?: string | null;
          phone?: string | null;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "contacts_company_fkey";
            columns: ["organization_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "contacts_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "contacts_owner_fkey";
            columns: ["organization_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["organization_id", "user_id"];
          },
        ];
      };
      deal_stage_history: {
        Row: {
          actor_id: string | null;
          created_at: string;
          deal_id: string;
          from_stage_id: string | null;
          id: string;
          organization_id: string;
          pipeline_id: string;
          to_stage_id: string;
        };
        Insert: {
          actor_id?: string | null;
          created_at?: string;
          deal_id: string;
          from_stage_id?: string | null;
          id?: string;
          organization_id: string;
          pipeline_id: string;
          to_stage_id: string;
        };
        Update: {
          actor_id?: string | null;
          created_at?: string;
          deal_id?: string;
          from_stage_id?: string | null;
          id?: string;
          organization_id?: string;
          pipeline_id?: string;
          to_stage_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "deal_stage_history_deal_fkey";
            columns: ["organization_id", "deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "deal_stage_history_from_fkey";
            columns: ["organization_id", "pipeline_id", "from_stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["organization_id", "pipeline_id", "id"];
          },
          {
            foreignKeyName: "deal_stage_history_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deal_stage_history_to_fkey";
            columns: ["organization_id", "pipeline_id", "to_stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["organization_id", "pipeline_id", "id"];
          },
        ];
      };
      deals: {
        Row: {
          archived_at: string | null;
          closed_at: string | null;
          company_id: string | null;
          created_at: string;
          currency: string;
          description: string | null;
          expected_close_date: string | null;
          id: string;
          name: string;
          organization_id: string;
          owner_id: string | null;
          pipeline_id: string;
          pipeline_stage_id: string;
          primary_contact_id: string | null;
          updated_at: string;
          value: number;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          closed_at?: string | null;
          company_id?: string | null;
          created_at?: string;
          currency: string;
          description?: string | null;
          expected_close_date?: string | null;
          id?: string;
          name: string;
          organization_id: string;
          owner_id?: string | null;
          pipeline_id: string;
          pipeline_stage_id: string;
          primary_contact_id?: string | null;
          updated_at?: string;
          value?: number;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          closed_at?: string | null;
          company_id?: string | null;
          created_at?: string;
          currency?: string;
          description?: string | null;
          expected_close_date?: string | null;
          id?: string;
          name?: string;
          organization_id?: string;
          owner_id?: string | null;
          pipeline_id?: string;
          pipeline_stage_id?: string;
          primary_contact_id?: string | null;
          updated_at?: string;
          value?: number;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "deals_company_fkey";
            columns: ["organization_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "deals_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "deals_owner_fkey";
            columns: ["organization_id", "owner_id"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["organization_id", "user_id"];
          },
          {
            foreignKeyName: "deals_pipeline_fkey";
            columns: ["organization_id", "pipeline_id"];
            isOneToOne: false;
            referencedRelation: "pipelines";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "deals_primary_contact_fkey";
            columns: ["organization_id", "primary_contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "deals_stage_fkey";
            columns: ["organization_id", "pipeline_id", "pipeline_stage_id"];
            isOneToOne: false;
            referencedRelation: "pipeline_stages";
            referencedColumns: ["organization_id", "pipeline_id", "id"];
          },
        ];
      };
      event_deliveries: {
        Row: {
          created_at: string;
          event_type: string;
          job_id: string;
          organization_id: string;
        };
        Insert: {
          created_at?: string;
          event_type: string;
          job_id: string;
          organization_id: string;
        };
        Update: {
          created_at?: string;
          event_type?: string;
          job_id?: string;
          organization_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "event_deliveries_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      import_jobs: {
        Row: {
          completed_at: string | null;
          created_at: string;
          created_by: string | null;
          error: string | null;
          failed_rows: number;
          filename: string;
          id: string;
          organization_id: string;
          processed_rows: number;
          reject_path: string | null;
          started_at: string | null;
          status: string;
          storage_path: string | null;
          successful_rows: number;
          total_rows: number | null;
        };
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          failed_rows?: number;
          filename: string;
          id?: string;
          organization_id: string;
          processed_rows?: number;
          reject_path?: string | null;
          started_at?: string | null;
          status?: string;
          storage_path?: never;
          successful_rows?: number;
          total_rows?: number | null;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          error?: string | null;
          failed_rows?: number;
          filename?: string;
          id?: string;
          organization_id?: string;
          processed_rows?: number;
          reject_path?: string | null;
          started_at?: string | null;
          status?: string;
          storage_path?: never;
          successful_rows?: number;
          total_rows?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "import_jobs_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_invitations: {
        Row: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string | null;
          organization_id: string;
          revoked_at: string | null;
          role: string;
          token_hash: string;
        };
        Insert: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email: string;
          expires_at: string;
          id?: string;
          invited_by?: string | null;
          organization_id: string;
          revoked_at?: string | null;
          role: string;
          token_hash: string;
        };
        Update: {
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
          email?: string;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          organization_id?: string;
          revoked_at?: string | null;
          role?: string;
          token_hash?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_invitations_accepted_by_fkey";
            columns: ["accepted_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_invitations_invited_by_fkey";
            columns: ["invited_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_invitations_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organization_members: {
        Row: {
          created_at: string;
          organization_id: string;
          role: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          organization_id: string;
          role: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          organization_id?: string;
          role?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "organization_members_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          slug: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name: string;
          slug: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          created_by?: string | null;
          id?: string;
          name?: string;
          slug?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      outbox_events: {
        Row: {
          aggregate_id: string;
          aggregate_type: string;
          attempts: number;
          created_at: string;
          event_type: string;
          failed_at: string | null;
          id: string;
          last_error: string | null;
          next_attempt_at: string;
          organization_id: string;
          payload: NonNullable<Json>;
          published_at: string | null;
          request_id: string | null;
          traceparent: string | null;
        };
        Insert: {
          aggregate_id: string;
          aggregate_type: string;
          attempts?: number;
          created_at?: string;
          event_type: string;
          failed_at?: string | null;
          id?: string;
          last_error?: string | null;
          next_attempt_at?: string;
          organization_id: string;
          payload: NonNullable<Json>;
          published_at?: string | null;
          request_id?: string | null;
          traceparent?: string | null;
        };
        Update: {
          aggregate_id?: string;
          aggregate_type?: string;
          attempts?: number;
          created_at?: string;
          event_type?: string;
          failed_at?: string | null;
          id?: string;
          last_error?: string | null;
          next_attempt_at?: string;
          organization_id?: string;
          payload?: NonNullable<Json>;
          published_at?: string | null;
          request_id?: string | null;
          traceparent?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "outbox_events_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      pipeline_stages: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          organization_id: string;
          pipeline_id: string;
          position: number;
          type: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          organization_id: string;
          pipeline_id: string;
          position: number;
          type: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          organization_id?: string;
          pipeline_id?: string;
          position?: number;
          type?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pipeline_stages_pipeline_fkey";
            columns: ["organization_id", "pipeline_id"];
            isOneToOne: false;
            referencedRelation: "pipelines";
            referencedColumns: ["organization_id", "id"];
          },
        ];
      };
      pipelines: {
        Row: {
          created_at: string;
          id: string;
          is_default: boolean;
          name: string;
          organization_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          is_default?: boolean;
          name: string;
          organization_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_default?: boolean;
          name?: string;
          organization_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "pipelines_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          avatar_url: string | null;
          created_at: string;
          display_name: string;
          id: string;
          updated_at: string;
        };
        Insert: {
          avatar_url?: string | null;
          created_at?: string;
          display_name: string;
          id: string;
          updated_at?: string;
        };
        Update: {
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string;
          id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      tasks: {
        Row: {
          archived_at: string | null;
          assigned_to: string | null;
          company_id: string | null;
          completed_at: string | null;
          contact_id: string | null;
          created_at: string;
          created_by: string | null;
          deal_id: string | null;
          description: string | null;
          due_at: string | null;
          id: string;
          organization_id: string;
          priority: string;
          status: string;
          title: string;
          updated_at: string;
          version: number;
        };
        Insert: {
          archived_at?: string | null;
          assigned_to?: string | null;
          company_id?: string | null;
          completed_at?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          deal_id?: string | null;
          description?: string | null;
          due_at?: string | null;
          id?: string;
          organization_id: string;
          priority?: string;
          status?: string;
          title: string;
          updated_at?: string;
          version?: number;
        };
        Update: {
          archived_at?: string | null;
          assigned_to?: string | null;
          company_id?: string | null;
          completed_at?: string | null;
          contact_id?: string | null;
          created_at?: string;
          created_by?: string | null;
          deal_id?: string | null;
          description?: string | null;
          due_at?: string | null;
          id?: string;
          organization_id?: string;
          priority?: string;
          status?: string;
          title?: string;
          updated_at?: string;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "tasks_assignee_fkey";
            columns: ["organization_id", "assigned_to"];
            isOneToOne: false;
            referencedRelation: "organization_members";
            referencedColumns: ["organization_id", "user_id"];
          },
          {
            foreignKeyName: "tasks_company_fkey";
            columns: ["organization_id", "company_id"];
            isOneToOne: false;
            referencedRelation: "companies";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "tasks_contact_fkey";
            columns: ["organization_id", "contact_id"];
            isOneToOne: false;
            referencedRelation: "contacts";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "tasks_deal_fkey";
            columns: ["organization_id", "deal_id"];
            isOneToOne: false;
            referencedRelation: "deals";
            referencedColumns: ["organization_id", "id"];
          },
          {
            foreignKeyName: "tasks_organization_id_fkey";
            columns: ["organization_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_invitation: {
        Args: { p_token_hash: string };
        Returns: {
          organization_id: string;
          role: string;
        }[];
      };
      change_member_role: {
        Args: { p_org_id: string; p_role: string; p_user_id: string };
        Returns: {
          created_at: string;
          organization_id: string;
          role: string;
          user_id: string;
        };
        SetofOptions: {
          from: "*";
          to: "organization_members";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      claim_outbox_events: {
        Args: { p_limit: number };
        Returns: {
          aggregate_id: string;
          aggregate_type: string;
          attempts: number;
          created_at: string;
          event_type: string;
          failed_at: string | null;
          id: string;
          last_error: string | null;
          next_attempt_at: string;
          organization_id: string;
          payload: NonNullable<Json>;
          published_at: string | null;
          request_id: string | null;
          traceparent: string | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "outbox_events";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      complete_task: {
        Args: { p_expected_version: number; p_org_id: string; p_task_id: string };
        Returns: {
          out_changed: boolean;
          out_task_id: string;
          out_version: number;
        }[];
      };
      create_invitation: {
        Args: { p_email: string; p_org_id: string; p_role: string; p_token_hash: string };
        Returns: {
          accepted_at: string | null;
          accepted_by: string | null;
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string | null;
          organization_id: string;
          revoked_at: string | null;
          role: string;
          token_hash: string;
        };
        SetofOptions: {
          from: "*";
          to: "organization_invitations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      create_organization: {
        Args: { p_name: string; p_slug: string };
        Returns: {
          created_at: string;
          created_by: string | null;
          id: string;
          name: string;
          slug: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "organizations";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      execute_automation_actions: {
        Args: {
          p_actions: Json;
          p_deal_id: string;
          p_event_id: string;
          p_execution_id: string;
          p_org_id: string;
          p_rule_id: string;
        };
        Returns: {
          out_completed: boolean;
          out_task_ids: string[];
        }[];
      };
      fail_import_job: {
        Args: { p_error: string; p_import_id: string; p_org_id: string };
        Returns: {
          completed_at: string | null;
          created_at: string;
          created_by: string | null;
          error: string | null;
          failed_rows: number;
          filename: string;
          id: string;
          organization_id: string;
          processed_rows: number;
          reject_path: string | null;
          started_at: string | null;
          status: string;
          storage_path: string | null;
          successful_rows: number;
          total_rows: number | null;
        };
        SetofOptions: {
          from: "*";
          to: "import_jobs";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      fail_outbox_event: {
        Args: { p_error: string; p_id: string };
        Returns: {
          aggregate_id: string;
          aggregate_type: string;
          attempts: number;
          created_at: string;
          event_type: string;
          failed_at: string | null;
          id: string;
          last_error: string | null;
          next_attempt_at: string;
          organization_id: string;
          payload: NonNullable<Json>;
          published_at: string | null;
          request_id: string | null;
          traceparent: string | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "outbox_events";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      find_import_duplicates: {
        Args: { p_emails: string[]; p_org_id: string };
        Returns: {
          normalized_email: string;
        }[];
      };
      get_dashboard: {
        Args: { p_org_id: string };
        Returns: {
          closing_this_month: number;
          deals_by_stage: Json;
          open_value: string;
          overdue_tasks: number;
          recent_deals: Json;
          revenue_by_month: Json;
          tasks_due_soon: Json;
          won_revenue: string;
        }[];
      };
      get_invitation_preview: {
        Args: { p_token_hash: string };
        Returns: {
          expires_at: string;
          inviter_name: string;
          organization_name: string;
          role: string;
          status: string;
        }[];
      };
      insert_import_contacts: {
        Args: { p_import_id: string; p_org_id: string; p_rows: Json };
        Returns: {
          inserted: number;
          skipped: number;
        }[];
      };
      list_companies: {
        Args: {
          p_after_id?: string;
          p_after_value?: string;
          p_archived?: string;
          p_dir?: string;
          p_industry?: string;
          p_limit: number;
          p_org_id: string;
          p_owner_id?: string;
          p_q?: string;
          p_sort?: string;
        };
        Returns: {
          archived_at: string | null;
          created_at: string;
          description: string | null;
          domain: string | null;
          id: string;
          industry: string | null;
          name: string;
          organization_id: string;
          owner_id: string | null;
          phone: string | null;
          updated_at: string;
          version: number;
          website: string | null;
        }[];
        SetofOptions: {
          from: "*";
          to: "companies";
          isOneToOne: false;
          isSetofReturn: true;
        };
      };
      list_contacts: {
        Args: {
          p_after_id?: string;
          p_after_value?: string;
          p_archived?: string;
          p_company_id?: string;
          p_dir?: string;
          p_limit: number;
          p_org_id: string;
          p_owner_id?: string;
          p_q?: string;
          p_sort?: string;
        };
        Returns: {
          archived_at: string;
          company_archived_at: string;
          company_id: string;
          company_name: string;
          created_at: string;
          email: string;
          first_name: string;
          full_name: string;
          id: string;
          job_title: string;
          last_name: string;
          normalized_email: string;
          notes: string;
          organization_id: string;
          owner_id: string;
          phone: string;
          updated_at: string;
          version: number;
        }[];
      };
      list_deals: {
        Args: {
          p_after_id?: string;
          p_after_value?: string;
          p_archived?: string;
          p_close_from?: string;
          p_close_to?: string;
          p_company_id?: string;
          p_contact_id?: string;
          p_dir?: string;
          p_limit: number;
          p_max_value?: number;
          p_min_value?: number;
          p_org_id: string;
          p_owner_id?: string;
          p_pipeline_id?: string;
          p_q?: string;
          p_sort?: string;
          p_stage_id?: string;
          p_status?: string;
        };
        Returns: {
          archived_at: string;
          closed_at: string;
          company_archived_at: string;
          company_id: string;
          company_name: string;
          contact_archived_at: string;
          contact_full_name: string;
          created_at: string;
          currency: string;
          description: string;
          expected_close_date: string;
          id: string;
          name: string;
          organization_id: string;
          owner_id: string;
          pipeline_id: string;
          pipeline_name: string;
          pipeline_stage_id: string;
          primary_contact_id: string;
          stage_name: string;
          stage_type: string;
          updated_at: string;
          value: string;
          version: number;
        }[];
      };
      list_invitations: {
        Args: {
          p_after_created_at?: string;
          p_after_id?: string;
          p_limit: number;
          p_org_id: string;
        };
        Returns: {
          created_at: string;
          email: string;
          expires_at: string;
          id: string;
          invited_by: string;
          invited_by_name: string;
          role: string;
        }[];
      };
      list_members: {
        Args: { p_after_id?: string; p_after_name?: string; p_limit: number; p_org_id: string };
        Returns: {
          avatar_url: string;
          display_name: string;
          joined_at: string;
          role: string;
          user_id: string;
        }[];
      };
      list_tasks: {
        Args: {
          p_after_id?: string;
          p_after_value?: string;
          p_archived?: string;
          p_assigned_to?: string;
          p_company_id?: string;
          p_contact_id?: string;
          p_deal_id?: string;
          p_dir?: string;
          p_due_after?: string;
          p_due_before?: string;
          p_limit: number;
          p_org_id: string;
          p_overdue?: boolean;
          p_q?: string;
          p_sort?: string;
          p_status?: string;
          p_unassigned?: boolean;
        };
        Returns: {
          archived_at: string;
          assigned_to: string;
          company_archived_at: string;
          company_id: string;
          company_name: string;
          completed_at: string;
          contact_archived_at: string;
          contact_full_name: string;
          contact_id: string;
          created_at: string;
          created_by: string;
          deal_archived_at: string;
          deal_id: string;
          deal_name: string;
          description: string;
          due_at: string;
          id: string;
          organization_id: string;
          priority: string;
          status: string;
          title: string;
          updated_at: string;
          version: number;
        }[];
      };
      move_deal_to_stage: {
        Args: {
          p_deal_id: string;
          p_expected_version: number;
          p_org_id: string;
          p_request_id?: string;
          p_to_stage_id: string;
          p_traceparent?: string;
        };
        Returns: {
          out_deal_id: string;
          out_from_stage_id: string;
          out_moved: boolean;
          out_version: number;
        }[];
      };
      remove_member: { Args: { p_org_id: string; p_user_id: string }; Returns: undefined };
      reopen_task: {
        Args: { p_expected_version: number; p_org_id: string; p_task_id: string };
        Returns: {
          out_changed: boolean;
          out_task_id: string;
          out_version: number;
        }[];
      };
      revoke_invitation: {
        Args: { p_invitation_id: string; p_org_id: string };
        Returns: undefined;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {},
  },
} as const;
