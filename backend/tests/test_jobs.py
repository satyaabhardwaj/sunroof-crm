"""Scheduled jobs for a hosted CRM (backend/jobs.py): Vercel Cron's GET /api/jobs/<name> with its bearer secret."""
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend import jobs


def client(ran):
    app = FastAPI()
    jobs.register(app, {'grip-pull': lambda: ran.append(1) or {'rows': 3}})
    return TestClient(app)


def test_a_job_runs_only_with_the_cron_secret(monkeypatch):
    ran = []
    c = client(ran)
    monkeypatch.delenv('CRON_SECRET', raising=False)
    assert c.get('/api/jobs/grip-pull').status_code == 404  # on this Mac: no secret, no jobs
    monkeypatch.setenv('CRON_SECRET', 'short')
    assert c.get('/api/jobs/grip-pull', headers={'Authorization': 'Bearer short'}).status_code == 404  # too short to trust
    monkeypatch.setenv('CRON_SECRET', 's' * 32)
    assert c.get('/api/jobs/grip-pull', headers={'Authorization': 'Bearer wrong'}).status_code == 404
    assert c.get('/api/jobs/nothing', headers={'Authorization': 'Bearer ' + 's' * 32}).status_code == 404
    r = c.get('/api/jobs/grip-pull', headers={'Authorization': 'Bearer ' + 's' * 32})
    assert r.status_code == 200 and r.json()['result'] == {'rows': 3} and ran == [1]


def test_the_hosted_schedule_names_only_jobs_that_exist():
    import json
    from pathlib import Path
    cfg = json.loads((Path(__file__).resolve().parents[2] / 'vercel.backend.json').read_text())
    assert {c['path'].rsplit('/', 1)[1] for c in cfg['crons']} == {'zoho-pull', 'zoho-push', 'openings'}  # the Grip sheet is no longer pulled (owner, 10 Dec 2026)


def test_the_zoho_read_plan_reads_each_module_only_when_due():
    """Owner, 10 Dec 2026: every module hourly, so a new lead reaches the CRM within the hour."""
    from datetime import datetime, timedelta, timezone
    from backend import zoho_mirror as z
    ist = timezone(timedelta(hours=5, minutes=30))
    noon, night = datetime(2026, 12, 10, 12, 0, tzinfo=ist), datetime(2026, 12, 10, 23, 0, tzinfo=ist)
    for module in ('Calls', 'Leads', 'Deals', 'Tasks'):
        assert not z.due(module, noon - timedelta(minutes=30), noon) and z.due(module, noon - timedelta(minutes=60), noon)
        assert z.due(module, night - timedelta(minutes=60), night)
    assert z.due('Leads', None, noon)  # never read: due
    assert len(z.PLAN['fields']['Leads']) <= 49  # one Zoho call per 100 leads (49 fields + id)


def test_a_slim_read_adds_to_the_record_and_never_empties_it():
    import inspect
    from backend import zoho_mirror as z
    src = inspect.getsource(z.upsert)
    assert "zoho_records.data || excluded.data' if merge" in src
