-- =====================================================================
-- V1 · rename the 0 % VAT tax "Exonéré de TVA".
-- Data only (a label of a standard tax), kept in a migration so preview
-- and production stay identical.
-- =====================================================================

update public.taxes
   set labels = '{"en":"VAT exempt","fr":"Exonéré de TVA","ar":"معفى من الأداء على القيمة المضافة"}'
 where tenant_id is null and code = 'TN-TVA-0';
