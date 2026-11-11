"""Presence: who has a record open right now, and who changed it last.

The apps call `presence` every few seconds while a record is open (a heartbeat). Heartbeats live only in Redis
(the cache), never in the database, and expire on their own. Anyone who may read the record may see who else has it
open; nothing else is revealed.
"""

import time

import frappe
from frappe.utils import get_fullname

WINDOW = 40  # seconds since the last heartbeat that still count as "has it open"


def _key(doctype: str, name: str) -> str:
	return f"monika:presence:{doctype}:{name}"


@frappe.whitelist(methods=["POST"])
def presence(doctype: str, name: str, editing: int | str = 0):
	frappe.has_permission(doctype, "read", doc=name, throw=True)
	key, now, me = _key(doctype, name), time.time(), frappe.session.user
	frappe.cache.hset(key, me, {"t": now, "editing": bool(int(editing))})
	viewers = []
	for user, beat in (frappe.cache.hgetall(key) or {}).items():
		user = user.decode() if isinstance(user, bytes) else user
		if not isinstance(beat, dict) or now - beat.get("t", 0) > WINDOW:
			frappe.cache.hdel(key, user)
		elif user != me:
			viewers.append({"user": user, "name": get_fullname(user), "editing": beat.get("editing", False), "seconds": int(now - beat["t"])})
	modified, modified_by = frappe.db.get_value(doctype, name, ["modified", "modified_by"])
	return {
		"viewers": sorted(viewers, key=lambda v: v["name"]),
		"modified": str(modified),
		"modified_by": modified_by,
		"modified_by_name": get_fullname(modified_by),
	}


@frappe.whitelist(methods=["POST"])
def leave(doctype: str, name: str):
	"""The record was closed: stop showing this user on it straight away."""
	frappe.cache.hdel(_key(doctype, name), frappe.session.user)
