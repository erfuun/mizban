"""DEV-ONLY management command to seed 'real-cafe-dev' using the normal panorama upload & processing pipeline.

Refuses to run when DEBUG=False. Never included in migrations or production fixtures.
Leaves 'sample-cafe-dev' completely untouched. Supports --clear to remove 'real-cafe-dev'.
"""
from __future__ import annotations

from datetime import time
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import UserRole
from apps.panoramas.models import PanoramaStatus, Space, TablePin
from apps.panoramas.schemas import TablePinCreateIn
from apps.panoramas.services import create_table_pin_for_space, upload_panorama_for_space
from apps.panoramas.tasks import process_panorama_image
from apps.venues.models import DesignAddon, OperatingHours, SubscriptionPlan, Venue, VenueType
from apps.venues.services import activate_subscription, invalidate_venue_cache

REAL_VENUE_SLUG = "real-cafe-dev"
REAL_VENUE_NAME = "کافه واقعی — توسعه"
SAMPLE_OWNER_PHONE = "09120009999"
SAMPLE_ADMIN_PHONE = "09120009998"
SAMPLE_PLAN_NAME = "طرح نمونه توسعه"
IMAGE_REL_PATH = Path("dev_assets") / "cafe-panorama-360-real.jpg"

SPACE_SPECS = [
    {
        "name": "سالن اصلی — کاشی فیروزه‌ای",
        "display_order": 1,
        "image_rel_path": Path("dev_assets") / "cafe-panorama-360-real.jpg",
        "pins": [
            ("میز ۱ (پنجره جلو)", 3, -34.0, -140.0, 65_000, False, "میز چوبی دونفره کنار پنجره قوسی با نور طبیعی"),
            ("میز ۲ (پنجره وسط)", 3, -22.0, -90.0, 75_000, False, "میز سه‌نفره کنار پنجره و فرش ایرانی"),
            ("میز ۳ (وسط سالن)", 2, -34.0, -11.0, 90_000, False, "میز دنج دونفره روی گلیم دستباف روبه‌روی بار فیروزه‌ای"),
            ("میز ۴ (پنجره راست)", 2, -27.0, 165.0, 110_000, True, "میز دونفره سمت راست کنار پنجره"),
        ],
    },
    {
        "name": "تراس روباز و سرسبز",
        "display_order": 2,
        "image_rel_path": Path("dev_assets") / "terrace-panorama-360.jpg",
        "pins": [
            ("میز ۵ (تراس چپ)", 2, -29.0, -79.0, 85_000, True, "میز دو نفره چوبی کنار گلدان‌های زیتون و سرخس"),
            ("میز ۶ (لانژ تراس)", 4, -23.0, 0.0, 140_000, True, "ست نشیمن چهارنفره زیر آلاچیق چوبی با دید کوهستان"),
            ("میز ۷ (بیسترو)", 2, -18.0, 47.0, 95_000, True, "میز بیسترو دونفره کنار درختچه انجیر و گل کاغذی"),
            ("میز ۸ (مبل گوشه)", 6, -27.0, 101.0, 190_000, True, "مبل راحتی L شکل مناسب جمع‌های دوستانه در تراس"),
        ],
    },
    {
        "name": "سالن عصرانه و VIP",
        "display_order": 3,
        "image_rel_path": Path("dev_assets") / "restaurant-panorama-360.jpg",
        "pins": [
            ("میز ۹ (کنار پنجره)", 2, -23.0, -112.0, 110_000, False, "میز دونفره رمانتیک کنار پنجره رو به نورهای شب"),
            ("میز ۱۰ (میز مرکزی)", 4, -20.0, -4.0, 160_000, False, "میز بلوط چهارنفره در مرکز سالن با نورپردازی گرم"),
            ("میز ۱۱ (دنج دیوار)", 2, -11.0, -47.0, 105_000, False, "میز آرام دونفره در امتداد پنجره‌های عصرانه"),
            ("میز ۱۲ (غرفه VIP)", 6, -20.0, 112.0, 260_000, False, "غرفه مخملی نیمه‌خصوصی زیر آباژور برنجی"),
        ],
    },
]


class Command(BaseCommand):
    help = "Seed (or --clear) DEV-ONLY 'real-cafe-dev' via the normal panorama upload/processing pipeline."

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Remove the DEV-ONLY 'real-cafe-dev' venue and its panorama/pins.",
        )

    def handle(self, *args, **options):
        if not getattr(settings, "DEBUG", False):
            raise CommandError("seed_dev_real_cafe is strictly for local development (DEBUG=True).")

        if options["clear"]:
            venue = Venue.objects.filter(slug=REAL_VENUE_SLUG).first()
            venue_id = venue.id if venue else None
            deleted, _ = Venue.objects.filter(slug=REAL_VENUE_SLUG).delete()
            if venue_id is not None:
                invalidate_venue_cache(venue_id, REAL_VENUE_SLUG)
            self.stdout.write(self.style.SUCCESS(f"Cleared '{REAL_VENUE_SLUG}' (rows removed: {deleted})."))
            return

        for spec in SPACE_SPECS:
            image_path = Path(settings.BASE_DIR) / spec["image_rel_path"]
            if not image_path.is_file():
                raise CommandError(f"Missing panorama source image at {image_path}")

        User = get_user_model()
        with transaction.atomic():
            owner, _ = User.objects.get_or_create(
                phone=SAMPLE_OWNER_PHONE,
                defaults={"role": UserRole.VENUE_OWNER},
            )
            admin, _ = User.objects.get_or_create(
                phone=SAMPLE_ADMIN_PHONE,
                defaults={"role": UserRole.ADMIN, "is_staff": True},
            )

            venue, _ = Venue.objects.get_or_create(
                slug=REAL_VENUE_SLUG,
                defaults={
                    "owner": owner,
                    "name": REAL_VENUE_NAME,
                    "city": "تهران",
                    "venue_type": VenueType.CAFE,
                    "address": "خیابان کریم‌خان — نمونه توسعه با تصویر ۳۶۰ واقعی",
                    "description": (
                        "داده نمونه توسعه با تصاویر پانورامای ۳۶۰ درجه ۴K "
                        "(تولید هوش مصنوعی، غیرعکاسی)."
                    ),
                    "is_approved": True,
                },
            )
            if not venue.is_approved:
                venue.is_approved = True
                venue.save(update_fields=["is_approved", "updated_at"])

            plan, _ = SubscriptionPlan.objects.get_or_create(
                name=SAMPLE_PLAN_NAME,
                defaults={"duration_days": 365, "price_toman": 0, "is_active": True},
            )
            if not venue.has_active_subscription():
                activate_subscription(venue, plan=plan, activated_by=admin, note="DEV-ONLY real-cafe-dev seed")

            spaces_with_specs: list[tuple[Space, dict]] = []
            for spec in SPACE_SPECS:
                space, _ = Space.objects.get_or_create(
                    venue=venue,
                    name=spec["name"],
                    defaults={"display_order": spec["display_order"], "is_active": True},
                )
                spaces_with_specs.append((space, spec))

        # Normal product upload + processing pipeline (outside transaction so on_commit / DB reads see UPLOADED)
        seeded_summary: list[str] = []
        for space, spec in spaces_with_specs:
            image_path = Path(settings.BASE_DIR) / spec["image_rel_path"]
            ready_pano = (
                space.panorama_images.filter(status=PanoramaStatus.READY, width__gte=4096)
                .order_by("-created_at")
                .first()
            )
            if ready_pano is not None:
                pano = ready_pano
            else:
                image_bytes = image_path.read_bytes()
                uploaded = SimpleUploadedFile(
                    name=image_path.name,
                    content=image_bytes,
                    content_type="image/jpeg",
                )
                pano = upload_panorama_for_space(owner, space.id, uploaded)
                process_panorama_image(str(pano.id))
                pano.refresh_from_db()

            if space.active_panorama_id != pano.id:
                space.active_panorama = pano
                space.save(update_fields=["active_panorama", "updated_at"])

            for table_number, capacity, pitch, yaw, fee, is_smoking, desc in spec["pins"]:
                existing_pin = TablePin.objects.filter(venue=venue, table_number=table_number).first()
                if existing_pin is None:
                    create_table_pin_for_space(
                        owner,
                        space.id,
                        TablePinCreateIn(
                            table_number=table_number,
                            capacity=capacity,
                            pitch=pitch,
                            yaw=yaw,
                            panorama_image_id=pano.id,
                            description=desc,
                            reservation_fee_toman=fee,
                            is_smoking=is_smoking,
                            is_active=True,
                        ),
                    )
                elif existing_pin.panorama_image_id != pano.id:
                    existing_pin.space = space
                    existing_pin.panorama_image = pano
                    existing_pin.pitch = pitch
                    existing_pin.yaw = yaw
                    existing_pin.description = desc
                    existing_pin.save(
                        update_fields=["space", "panorama_image", "pitch", "yaw", "description", "updated_at"]
                    )

            seeded_summary.append(
                f"space_id={space.id}({pano.width}x{pano.height}, pins={space.table_pins.count()})"
            )

        with transaction.atomic():
            for weekday in OperatingHours.Weekday.values:
                OperatingHours.objects.update_or_create(
                    venue=venue,
                    weekday=weekday,
                    defaults={
                        "open_time": time(9, 0),
                        "close_time": time(23, 0),
                    },
                )

            sample_addons = [
                ("گل‌آرایی میز", 120_000),
                ("شمع و دیزاین رمانتیک", 80_000),
                ("کیک کوچک تولد", 250_000),
            ]
            for title, fee in sample_addons:
                DesignAddon.objects.update_or_create(
                    venue=venue,
                    title=title,
                    defaults={
                        "fee": fee,
                        "is_active": True,
                    },
                )

        invalidate_venue_cache(venue.id, venue.slug)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded DEV-ONLY venue '{venue.name}' (id={venue.id}, slug={venue.slug}), "
                f"spaces=[{', '.join(seeded_summary)}], "
                f"hours={venue.operating_hours.count()}, "
                f"addons={venue.design_addons.filter(is_active=True).count()}"
            )
        )
