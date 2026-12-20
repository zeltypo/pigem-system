"""What each accepted Philippine ID normally shows, so screening judges each ID by its own layout.

birth_date: "yes" = always printed, "usually" = most cards print it, "no" = usually not printed
            (a missing birth date is then normal and is not a problem).
expiry:     "yes" = has an expiry or "valid until" date, "sometimes", "no" = no expiry date.
mrz:        True when the ID has the machine-readable lines (<<<) at the bottom.

The keys are the categories that comparison.py detects from the selected ID type.
To add an ID: add one entry here and its keywords in comparison._classify_id_category.
"""

PROFILES = {
    "passport": {
        "label": "Philippine Passport", "birth_date": "yes", "expiry": "yes", "mrz": True,
        "number": "Passport number (1-2 letters, 7 digits, optional letter)",
        "front": "data page: photo, name, birth date, passport number, expiry date, two MRZ lines",
        "back": "a passport has no back side; the second photo may be another page",
    },
    "driver_license": {
        "label": "Driver's License (LTO)", "birth_date": "yes", "expiry": "yes", "mrz": False,
        "number": "License number (1 letter and 10 digits)",
        "front": "photo, name, birth date, address, license number, expiry date",
        "back": "restrictions, conditions, blood type, emergency contact",
    },
    "national_id": {
        "label": "Philippine National ID (PhilSys)", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "PCN (16 digits) or PSN",
        "front": "photo, PCN, name, birth date, address",
        "back": "sex, blood type, marital status, place of birth, QR code",
    },
    "umid": {
        "label": "UMID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "CRN (12 digits)",
        "front": "photo, CRN, name, sex, birth date, address",
        "back": "signature, emergency contact, barcode",
    },
    "sss_gsis": {
        "label": "SSS / GSIS ID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "SSS number (10 digits) or GSIS number",
        "front": "photo, name, SSS or GSIS number, birth date", "back": "signature, emergency contact",
    },
    "philhealth": {
        "label": "PhilHealth ID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "PhilHealth PIN (12 digits)",
        "front": "photo, PIN, name, birth date, sex, address", "back": "signature or member details",
    },
    "postal": {
        "label": "Postal ID", "birth_date": "yes", "expiry": "yes", "mrz": False,
        "number": "PRN (12-13 characters)",
        "front": "photo, PRN, name, address, birth date, valid until date", "back": "QR code and signature",
    },
    "prc": {
        "label": "PRC ID", "birth_date": "yes", "expiry": "yes", "mrz": False,
        "number": "PRC registration number (7 digits)",
        "front": "photo, name, profession, registration number, registration date, valid until date",
        "back": "birth date, signature, and other details",
    },
    "tin": {
        "label": "TIN ID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "TIN (9-12 digits)",
        "front": "photo, TIN, name, address, birth date, date issued", "back": "signature and instructions",
    },
    "voter": {
        "label": "Voter's ID", "birth_date": "yes", "expiry": "no", "mrz": False,
        "number": "VIN (letters and digits)",
        "front": "photo, VIN, name, birth date, civil status, address", "back": "signature and thumbmark",
    },
    "pagibig": {
        "label": "Pag-IBIG ID", "birth_date": "usually", "expiry": "no", "mrz": False,
        "number": "Pag-IBIG MID number (12 digits)",
        "front": "photo, name, MID number", "back": "signature and member details",
    },
    "senior": {
        "label": "Senior Citizen's ID", "birth_date": "usually", "expiry": "no", "mrz": False,
        "number": "OSCA ID number",
        "front": "photo, name, OSCA number, birth date or age, address", "back": "city or municipality details",
    },
    "barangay": {
        "label": "Barangay ID", "birth_date": "usually", "expiry": "sometimes", "mrz": False,
        "number": "Barangay ID or control number",
        "front": "photo, name, address, barangay name", "back": "emergency contact, birth date in some barangays",
    },
    "police_clearance": {
        "label": "Police Clearance", "birth_date": "yes", "expiry": "yes", "mrz": False,
        "number": "Clearance ID number",
        "front": "photo, name, address, birth date, birth place, valid until date, QR code",
        "back": "a clearance is one page; the second photo may be blank or another page",
    },
    "student": {
        "label": "Student ID", "birth_date": "no", "expiry": "sometimes", "mrz": False,
        "number": "Student number",
        "front": "photo, name, school name, student number, course",
        "back": "school year or validation sticker, emergency contact; usually no birth date",
    },
    "company": {
        "label": "Company ID", "birth_date": "no", "expiry": "sometimes", "mrz": False,
        "number": "Employee number",
        "front": "photo, name, company name, employee number, position",
        "back": "emergency contact or company address; usually no birth date",
    },
}

# Any other accepted ID (AFP, PNP, PAF, Firearms License, ACR, OFW, IBP...).
OTHER = {
    "label": "Other accepted ID", "birth_date": "usually", "expiry": "sometimes", "mrz": False,
    "number": "ID number as printed", "front": "photo, name, ID number", "back": "varies by ID",
}


def profile_for(category):
    """The profile for a category from comparison._classify_id_category ("" = unknown)."""
    return PROFILES.get(category or "", OTHER)


def model_summary(category):
    """Short facts for the AI prompts: what this ID type normally shows."""
    profile = profile_for(category)
    return {
        "id_type": profile["label"],
        "prints_birth_date": profile["birth_date"],
        "has_expiry_date": profile["expiry"],
        "has_mrz": profile["mrz"],
        "id_number": profile["number"],
        "front_usually_shows": profile["front"],
        "back_usually_shows": profile["back"],
    }
