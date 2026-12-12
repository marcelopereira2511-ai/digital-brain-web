GRANT DELETE ON public.whatsapp_log TO authenticated;
CREATE POLICY messages_delete_owner ON public.whatsapp_log FOR DELETE TO authenticated USING (user_id=(SELECT auth.uid()));
