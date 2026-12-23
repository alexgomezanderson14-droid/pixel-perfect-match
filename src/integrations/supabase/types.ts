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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      actos: {
        Row: {
          created_at: string
          descripcion: string
          dia: string
          fuente_oficial_url: string | null
          hora: string
          id: string
          imagen_url: string | null
          lat: number | null
          lng: number | null
          lugar: string
          municipio_id: string | null
          origen: string
          penya_id: string | null
          publicado: boolean
          tipo: string
          titulo: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descripcion?: string
          dia: string
          fuente_oficial_url?: string | null
          hora?: string
          id?: string
          imagen_url?: string | null
          lat?: number | null
          lng?: number | null
          lugar?: string
          municipio_id?: string | null
          origen?: string
          penya_id?: string | null
          publicado?: boolean
          tipo?: string
          titulo: string
        }
        Update: {
          created_at?: string
          descripcion?: string
          dia?: string
          fuente_oficial_url?: string | null
          hora?: string
          id?: string
          imagen_url?: string | null
          lat?: number | null
          lng?: number | null
          lugar?: string
          municipio_id?: string | null
          origen?: string
          penya_id?: string | null
          publicado?: boolean
          tipo?: string
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "actos_municipio_id_fkey"
            columns: ["municipio_id"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["id"]
          },
        ]
      }
      eventos: {
        Row: {
          created_at: string
          descripcion: string
          dia: string
          hora: string
          id: string
          imagen_url: string | null
          lugar: string
          penya_id: string | null
          publicado: boolean
          titulo: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descripcion?: string
          dia?: string
          hora?: string
          id?: string
          imagen_url?: string | null
          lugar?: string
          penya_id?: string | null
          publicado?: boolean
          titulo?: string
        }
        Update: {
          created_at?: string
          descripcion?: string
          dia?: string
          hora?: string
          id?: string
          imagen_url?: string | null
          lugar?: string
          penya_id?: string | null
          publicado?: boolean
          titulo?: string
        }
        Relationships: [
          {
            foreignKeyName: "eventos_penya_id_fkey"
            columns: ["penya_id"]
            isOneToOne: false
            referencedRelation: "penyes"
            referencedColumns: ["id"]
          },
        ]
      }
      municipio_content: {
        Row: {
          clave: string
          municipio_id: string
          updated_at: string
          valor: string
        }
        ComputedFields: never
        Insert: {
          clave: string
          municipio_id: string
          updated_at?: string
          valor?: string
        }
        Update: {
          clave?: string
          municipio_id?: string
          updated_at?: string
          valor?: string
        }
        Relationships: [
          {
            foreignKeyName: "municipio_content_municipio_id_fkey"
            columns: ["municipio_id"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["id"]
          },
        ]
      }
      municipios: {
        Row: {
          id: string
          nombre: string
        }
        ComputedFields: never
        Insert: {
          id: string
          nombre: string
        }
        Update: {
          id?: string
          nombre?: string
        }
        Relationships: []
      }
      penya_fotos: {
        Row: {
          created_at: string
          descripcion: string
          destacada: boolean
          id: string
          penya_id: string
          url: string
          visible: boolean
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descripcion?: string
          destacada?: boolean
          id?: string
          penya_id: string
          url: string
          visible?: boolean
        }
        Update: {
          created_at?: string
          descripcion?: string
          destacada?: boolean
          id?: string
          penya_id?: string
          url?: string
          visible?: boolean
        }
        Relationships: []
      }
      penya_invitaciones: {
        Row: {
          activa: boolean
          caduca_en: string
          creado_en: string
          creado_por: string
          id: string
          penya_id: string
          token: string
        }
        ComputedFields: never
        Insert: {
          activa?: boolean
          caduca_en?: string
          creado_en?: string
          creado_por: string
          id?: string
          penya_id: string
          token?: string
        }
        Update: {
          activa?: boolean
          caduca_en?: string
          creado_en?: string
          creado_por?: string
          id?: string
          penya_id?: string
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "penya_invitaciones_penya_id_fkey"
            columns: ["penya_id"]
            isOneToOne: false
            referencedRelation: "penyes"
            referencedColumns: ["id"]
          },
        ]
      }
      penya_miembros: {
        Row: {
          avatar_url: string | null
          display_name: string
          email: string | null
          estado: string
          id: string
          invitacion_id: string | null
          joined_at: string
          nombre_completo: string | null
          penya_id: string
          referencia_verificacion: string | null
          revisado_en: string | null
          revisado_por: string | null
          solicitado_en: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          display_name?: string
          email?: string | null
          estado?: string
          id?: string
          invitacion_id?: string | null
          joined_at?: string
          nombre_completo?: string | null
          penya_id: string
          referencia_verificacion?: string | null
          revisado_en?: string | null
          revisado_por?: string | null
          solicitado_en?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          display_name?: string
          email?: string | null
          estado?: string
          id?: string
          invitacion_id?: string | null
          joined_at?: string
          nombre_completo?: string | null
          penya_id?: string
          referencia_verificacion?: string | null
          revisado_en?: string | null
          revisado_por?: string | null
          solicitado_en?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "penya_miembros_invitacion_id_fkey"
            columns: ["invitacion_id"]
            isOneToOne: false
            referencedRelation: "penya_invitaciones"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "penya_miembros_penya_id_fkey"
            columns: ["penya_id"]
            isOneToOne: false
            referencedRelation: "penyes"
            referencedColumns: ["id"]
          },
        ]
      }
      penyes: {
        Row: {
          created_at: string
          direccion: string | null
          estado: string
          foto_url: string | null
          id: string
          informacion: string
          instagram: string | null
          lat: number | null
          lng: number | null
          miembros_actuales: number | null
          municipio_id: string
          nombre: string
          tiene_evento: boolean
          tipo_musica: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          direccion?: string | null
          estado?: string
          foto_url?: string | null
          id?: string
          informacion?: string
          instagram?: string | null
          lat?: number | null
          lng?: number | null
          miembros_actuales?: number | null
          municipio_id?: string
          nombre: string
          tiene_evento?: boolean
          tipo_musica?: string
        }
        Update: {
          created_at?: string
          direccion?: string | null
          estado?: string
          foto_url?: string | null
          id?: string
          informacion?: string
          instagram?: string | null
          lat?: number | null
          lng?: number | null
          miembros_actuales?: number | null
          municipio_id?: string
          nombre?: string
          tiene_evento?: boolean
          tipo_musica?: string
        }
        Relationships: [
          {
            foreignKeyName: "penyes_municipio_id_fkey"
            columns: ["municipio_id"]
            isOneToOne: false
            referencedRelation: "municipios"
            referencedColumns: ["id"]
          },
        ]
      }
      perfiles_usuario: {
        Row: {
          avatar_url: string | null
          created_at: string
          localidad: string | null
          nombre_completo: string
          nombre_visible: string
          referencia_festera: string | null
          telefono: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          localidad?: string | null
          nombre_completo?: string
          nombre_visible?: string
          referencia_festera?: string | null
          telefono?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          localidad?: string | null
          nombre_completo?: string
          nombre_visible?: string
          referencia_festera?: string | null
          telefono?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      site_content: {
        Row: {
          clave: string
          updated_at: string
          valor: string
        }
        ComputedFields: never
        Insert: {
          clave: string
          updated_at?: string
          valor?: string
        }
        Update: {
          clave?: string
          updated_at?: string
          valor?: string
        }
        Relationships: []
      }
      site_feedback: {
        Row: {
          created_at: string
          descripcion: string
          email: string | null
          estado: string
          id: string
          pagina: string | null
          tipo: string
          titulo: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descripcion?: string
          email?: string | null
          estado?: string
          id?: string
          pagina?: string | null
          tipo?: string
          titulo: string
        }
        Update: {
          created_at?: string
          descripcion?: string
          email?: string | null
          estado?: string
          id?: string
          pagina?: string | null
          tipo?: string
          titulo?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      actualizar_configuracion_penya: {
        Args: { p_clave: string; p_penya_id: string; p_valor: Json }
        Returns: Json
      }
      admin_actualizar_miembro_penya: {
        Args: {
          p_localidad: string
          p_miembro_id: string
          p_nombre_completo: string
          p_nombre_visible: string
          p_referencia_verificacion: string
          p_telefono: string
        }
        Returns: Json
      }
      admin_eliminar_miembro_penya: {
        Args: { p_miembro_id: string }
        Returns: Json
      }
      crear_invitacion_penya: { Args: { p_penya_id: string }; Returns: Json }
      revisar_solicitud_penya: {
        Args: { p_aprobar: boolean; p_miembro_id: string }
        Returns: Json
      }
      solicitar_pertenecer_penya: {
        Args: { p_penya_id: string; p_token?: string }
        Returns: Json
      }
      solicitar_pertenecer_penya_con_datos: {
        Args: {
          p_nombre_completo: string
          p_penya_id: string
          p_referencia_verificacion: string
          p_token: string
        }
        Returns: Json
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
