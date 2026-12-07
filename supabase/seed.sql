-- The demo seller and her catalogue (the products the deal engine understands).
-- Phones are left empty: add them in the app (Setu → Profile and Buyers).
insert into sellers (id, name, phone, language)
values ('00000000-0000-4000-8000-000000000001', 'Soumya', null, 'hi-IN')
on conflict (id) do nothing;

insert into products (seller_id, name, size_grade, unit, box_weight_kg, floor_price_paise, list_price_paise) values
  ('00000000-0000-4000-8000-000000000001', 'E6013', '2.5', 'box', 20, 142000, 150000),
  ('00000000-0000-4000-8000-000000000001', 'E6013', '3.15', 'box', 20, 140000, 145000),
  ('00000000-0000-4000-8000-000000000001', 'E7018', '3.15', 'box', 20, 228000, 240000)
on conflict (seller_id, name, size_grade, unit) do nothing;
