-- SOLO LECTURA. Contactos que aceptaron por email y siguen sin unir a su cuenta. No cambia nada.
-- Desde el SQL 72 se unen solos al entrar en «Mi cuenta»; esto sirve para ver los que quedan.
--   unir      → cuenta confirmada con el mismo email. Se puede unir ahora con la reparación de abajo.
--   colisión  → esa cuenta ya es contacto de la misma persona con otra fila. No se toca sola.
--   repetido  → la misma persona tiene varias filas con ese email. Solo se une la que aceptó antes.
--   ambiguo   → hay más de una cuenta con ese email. Mirarlo a mano.
--   propio    → el email es el de quien invita. No se une.
--   sin confirmar / sin cuenta → no hay nada que unir.
with filas as (
  select pc.id, pc.propietario_id, pc.aceptada_en, lower(btrim(pc.email)) as email
  from public.personas_confianza pc
  where pc.estado='aceptada' and pc.usuario_id is null and nullif(btrim(pc.email),'') is not null
), cuentas as (
  select f.id, count(u.id) as total, count(u.id) filter (where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) as confirmadas,
    min(u.id::text) filter (where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)) as cuenta
  from filas f left join auth.users u on lower(btrim(u.email))=f.email group by f.id
)
select f.id as contacto, c.cuenta, f.aceptada_en,
  case when c.confirmadas>1 then 'ambiguo'
    when c.confirmadas=0 and c.total>0 then 'sin confirmar'
    when c.total=0 then 'sin cuenta'
    when c.cuenta::uuid=f.propietario_id then 'propio'
    when exists(select 1 from public.personas_confianza x where x.propietario_id=f.propietario_id and x.usuario_id=c.cuenta::uuid) then 'colisión'
    when exists(select 1 from filas o where o.propietario_id=f.propietario_id and o.email=f.email
      and (coalesce(o.aceptada_en,'infinity'),o.id)<(coalesce(f.aceptada_en,'infinity'),f.id)) then 'repetido'
    else 'unir' end as resultado
from filas f join cuentas c using(id) order by resultado, f.aceptada_en;

-- REPARACIÓN, de una en una y solo si la consulta dice «unir». Conserva fecha, estado y mascotas.
-- Quitar los guiones, poner el id del contacto y ejecutar. Devuelve true si lo ha unido.
-- select public.vincular_contacto_v2('00000000-0000-0000-0000-000000000000');
-- Para deshacerla:
-- update public.personas_confianza set usuario_id=null where id='00000000-0000-0000-0000-000000000000';
