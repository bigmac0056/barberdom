-- Удаляет тестовые данные (клиенты с именем RACE TEST / TEST…) и их записи.
-- Записи удаляются первыми: на клиента ссылаются appointments (поэтому из
-- Table Editor клиента удалить нельзя — база защищает историю записей).
delete from public.appointments
where client_id in (select id from public.clients where name like 'RACE TEST%' or name like 'TEST%');

delete from public.clients
where name like 'RACE TEST%' or name like 'TEST%';
