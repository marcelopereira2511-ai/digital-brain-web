export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      log_entries: {
        Row: {
          created_at: string
          event_type: string
          happened_at: string
          icon: string
          id: string
          project_id: string
          recorded_by: string | null
          source_id: string
          title: string
          user_id: string
        }
        Insert: {
          created_at?: string
          event_type: string
          happened_at: string
          icon: string
          id?: string
          project_id: string
          recorded_by?: string | null
          source_id: string
          title: string
          user_id: string
        }
        Update: {
          created_at?: string
          event_type?: string
          happened_at?: string
          icon?: string
          id?: string
          project_id?: string
          recorded_by?: string | null
          source_id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "log_entries_project_owner_fk"
            columns: ["project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      mcp_rate_limit: {
        Row: {
          request_count: number
          window_start: string
        }
        Insert: {
          request_count?: number
          window_start: string
        }
        Update: {
          request_count?: number
          window_start?: string
        }
        Relationships: []
      }
      pending_actions: {
        Row: {
          confidence: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          jump_queue: boolean
          last_modified_by: string | null
          origin: string
          project_id: string
          recorded_by: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          confidence?: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          jump_queue?: boolean
          last_modified_by?: string | null
          origin?: string
          project_id: string
          recorded_by?: string | null
          status?: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          confidence?: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          jump_queue?: boolean
          last_modified_by?: string | null
          origin?: string
          project_id?: string
          recorded_by?: string | null
          status?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "pending_actions_project_owner_fk"
            columns: ["project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      playbooks: {
        Row: {
          content: string
          created_at: string
          id: string
          recorded_by: string
          summary: string
          title: string
          updated_at: string
        }
        Insert: {
          content: string
          created_at?: string
          id?: string
          recorded_by?: string
          summary: string
          title: string
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          recorded_by?: string
          summary?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      project_summary_log: {
        Row: {
          confidence: string
          content: string
          created_at: string
          id: string
          last_modified_by: string | null
          project_id: string
          recorded_by: string | null
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          confidence?: string
          content?: string
          created_at?: string
          id?: string
          last_modified_by?: string | null
          project_id: string
          recorded_by?: string | null
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          confidence?: string
          content?: string
          created_at?: string
          id?: string
          last_modified_by?: string | null
          project_id?: string
          recorded_by?: string | null
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "project_summary_log_project_owner_fk"
            columns: ["project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
      projects: {
        Row: {
          created_at: string
          id: string
          last_modified_by: string | null
          project: string | null
          recorded_by: string | null
          status: string
          summary: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          last_modified_by?: string | null
          project?: string | null
          recorded_by?: string | null
          status?: string
          summary?: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          created_at?: string
          id?: string
          last_modified_by?: string | null
          project?: string | null
          recorded_by?: string | null
          status?: string
          summary?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      whatsapp_log: {
        Row: {
          confidence: string
          created_at: string
          id: string
          last_modified_by: string | null
          message: string
          project_id: string
          recorded_by: string | null
          sender: string
          sent_at: string
          title: string
          updated_at: string
          user_id: string
        }
        Insert: {
          confidence?: string
          created_at?: string
          id?: string
          last_modified_by?: string | null
          message: string
          project_id: string
          recorded_by?: string | null
          sender: string
          sent_at: string
          title: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          confidence?: string
          created_at?: string
          id?: string
          last_modified_by?: string | null
          message?: string
          project_id?: string
          recorded_by?: string | null
          sender?: string
          sent_at?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_log_project_owner_fk"
            columns: ["project_id", "user_id"]
            isOneToOne: false
            referencedRelation: "projects"
            referencedColumns: ["id", "user_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      delete_archived_project: {
        Args: {
          p_confirmation: string
          p_counts: Json
          p_project_id: string
          p_version: string
        }
        Returns: boolean
      }
      increment_mcp_rate_limit: { Args: { p_token: string }; Returns: number }
      mcp_add_message: {
        Args: {
          p_confidence: string
          p_message: string
          p_project_id: string
          p_sender: string
          p_sent_at: string
          p_title: string
          p_token: string
        }
        Returns: {
          confidence: string
          created_at: string
          id: string
          last_modified_by: string | null
          message: string
          project_id: string
          recorded_by: string | null
          sender: string
          sent_at: string
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "whatsapp_log"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_add_summary_entry: {
        Args: {
          p_confidence: string
          p_content: string
          p_project_id: string
          p_title: string
          p_token: string
        }
        Returns: {
          confidence: string
          content: string
          created_at: string
          id: string
          last_modified_by: string | null
          project_id: string
          recorded_by: string | null
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "project_summary_log"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_create_pending_action: {
        Args: {
          p_confidence?: string
          p_description?: string
          p_due_date?: string
          p_project_id: string
          p_title: string
          p_token: string
        }
        Returns: {
          confidence: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          jump_queue: boolean
          last_modified_by: string | null
          origin: string
          project_id: string
          recorded_by: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "pending_actions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_create_playbook: {
        Args: {
          p_content: string
          p_summary: string
          p_title: string
          p_token: string
        }
        Returns: {
          content: string
          created_at: string
          id: string
          recorded_by: string
          summary: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "playbooks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_create_project: {
        Args: {
          p_description?: string
          p_status?: string
          p_title: string
          p_token: string
        }
        Returns: {
          created_at: string
          id: string
          last_modified_by: string | null
          project: string | null
          recorded_by: string | null
          status: string
          summary: string
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "projects"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_get_playbook: {
        Args: { p_playbook_id: string; p_token: string }
        Returns: {
          content: string
          created_at: string
          id: string
          recorded_by: string
          summary: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "playbooks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_list_pending_actions: {
        Args: { p_project_id?: string; p_status?: string; p_token: string }
        Returns: {
          confidence: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          jump_queue: boolean
          last_modified_by: string | null
          origin: string
          project_id: string
          recorded_by: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "pending_actions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      mcp_list_playbooks: {
        Args: { p_token: string }
        Returns: {
          created_at: string
          id: string
          summary: string
          title: string
          updated_at: string
        }[]
      }
      mcp_list_projects: {
        Args: { p_status?: string; p_token: string }
        Returns: {
          created_at: string
          id: string
          last_modified_by: string | null
          project: string | null
          recorded_by: string | null
          status: string
          summary: string
          title: string
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "projects"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      mcp_read_project: {
        Args: { p_project_id: string; p_since?: string; p_token: string }
        Returns: Json
      }
      mcp_update_pending_action_status: {
        Args: { p_action_id: string; p_status: string; p_token: string }
        Returns: {
          confidence: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          jump_queue: boolean
          last_modified_by: string | null
          origin: string
          project_id: string
          recorded_by: string | null
          status: string
          title: string
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "pending_actions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mcp_update_playbook: {
        Args: {
          p_content?: string
          p_playbook_id: string
          p_summary?: string
          p_title?: string
          p_token: string
        }
        Returns: {
          content: string
          created_at: string
          id: string
          recorded_by: string
          summary: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "playbooks"
          isOneToOne: true
          isSetofReturn: false
        }
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
