"""Read a single company's planning snapshot. Never print private records."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess


def revisions(path):
    docs = []
    for file in sorted(path.glob("revision-*.json")):
        if file.is_symlink() or file.name != f"revision-{len(docs)+1:010}.json":
            raise ValueError("Unexpected revision filename or gap")
        doc = json.loads(file.read_text())
        if doc["revision"] != len(docs)+1:
            raise ValueError("Invalid revision chain")
        docs.append(doc)
    return docs


def plans(root, company):
    if not root.is_dir():
        raise ValueError("Missing finance root")
    base = root/company
    cases = base/"scenarios"
    if base.is_symlink() or cases.is_symlink():
        raise ValueError("Unexpected link")
    result = []
    for path in [base, *sorted(cases.glob("*"))]:
        if path != base and (path.is_symlink() or not path.is_dir() or path.name == "base"):
            raise ValueError("Unexpected scenario")
        docs = revisions(path)
        if docs:
            result.append({"id": "base" if path == base else path.name, "documents": docs})
    return result


SQL = """
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT json_build_object('companyId', c.id, 'name',c.name,'currency',c.currency,
 'shares',COALESCE((SELECT json_agg(json_build_object('companyId',s."companyId",
 'shareClassId',s."shareClassId",'stakeholderId',s."stakeholderId",'certificateId',s."certificateId",
 'quantity',s.quantity,'status',s.status) ORDER BY s.id) FROM "Share" s WHERE s."companyId"=c.id),'[]'),
 'records',COALESCE((SELECT json_agg(r ORDER BY r.kind,r.id) FROM (
 SELECT id,"companyId",'Officer' AS kind,name AS title,role AS detail FROM "CompanyOfficer"
 UNION ALL SELECT id,"companyId",'Registration',type,status FROM "CompanyIdentifier"
 UNION ALL SELECT id,"companyId",'Obligation',title,status FROM "CompanyObligation"
 ) r WHERE r."companyId"=c.id),'[]'))
FROM "Company" c WHERE c.id=:'company';
COMMIT;
"""


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("company")
    parser.add_argument("destination", type=Path)
    parser.add_argument("--plans", type=Path)
    parser.add_argument("--iotadb", action="store_true")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", args.company):
        parser.error("Invalid company")
    if args.iotadb:
        # Read an existing JSON document from the durable RESP row store.
        data = json.loads(subprocess.check_output(["redis-cli", "--raw", "-h", "127.0.0.1",
            "-p", os.environ.get("IOTADB_RESP_PORT", "6379"), "GET", "captable:v1:"+args.company]))
    else:
        if not args.plans:
            parser.error("Supply the verified --plans directory")
        data = json.loads(subprocess.check_output(["psql","-XqAtw","-v","ON_ERROR_STOP=1",
            "-v","company="+args.company], input=SQL.encode()))
        data["scenarios"] = plans(args.plans, args.company)
    if data["companyId"] != args.company:
        raise ValueError("Wrong company")
    raw = json.dumps(data, separators=(",", ":")).encode()
    if len(raw)>131072:
        raise ValueError("Snapshot too large. Keep source intact.")
    with os.fdopen(os.open(args.destination, os.O_CREAT|os.O_EXCL|os.O_WRONLY, 0o600),"wb") as out:
        out.write(raw)
    print("Exported", len(data["scenarios"]), "scenarios and", len(data["shares"]), "share rows")


if __name__ == "__main__":
    main()
