-- GO-LIVE ONLY, after 20261230000310: award talk points from Podium calls every 10 minutes, 7 AM to 9 PM ET, just after new-leads-sync.
select cron.schedule('call-list-tally', '8-59/10 11-23,0-1 * * *', $$select public.call_list_tally()$$);
