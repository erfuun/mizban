"""Management command to seed a single realistic demo cafe for staging/demo environments.

Clears any leftover dev seed venues ('sample-cafe-dev', 'real-cafe-dev') and seeds
one approved, subscribed venue ('firoozeh-cafe' / 'کافه فیروزه') with 3 spaces,
12 table pins, 4K 360-degree panoramas, operating hours, design add-ons,
subscription plans, and realistic completed-booking customer reviews.
"""
from __future__ import annotations

from datetime import UTC, datetime, time, timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import UserRole
from apps.bookings.models import Booking, BookingAddon, BookingStatus
from apps.panoramas.models import PanoramaStatus, Space, TablePin
from apps.panoramas.schemas import TablePinCreateIn
from apps.panoramas.services import create_table_pin_for_space, upload_panorama_for_space
from apps.panoramas.tasks import process_panorama_image
from apps.reviews.models import Review
from apps.venues.management.commands.seed_dev_real_cafe import SPACE_SPECS
from apps.venues.models import (
    DesignAddon,
    OperatingHours,
    SubscriptionPlan,
    Venue,
    VenueReviewStatus,
    VenueType,
)
from apps.venues.services import activate_subscription, invalidate_venue_cache

DEMO_VENUE_SLUG = "firoozeh-cafe"
DEMO_VENUE_NAME = "کافه فیروزه"
DEMO_VENUE_CITY = "تهران"
DEMO_VENUE_ADDRESS = "خیابان کریم‌خان زند، پلاک ۴۸"
DEMO_VENUE_DESCRIPTION = (
    "کافه و رستوران فیروزه با سالن اصلی کاشی فیروزه‌ای، تراس روباز سرسبز و سالن VIP — "
    "رزرو آنلاین میز با تور سه‌بعدی ۳۶۰ درجه"
)
DEMO_OWNER_PHONE = "09134795026"
DEMO_ADMIN_PHONE = "09387995150"
DEMO_PLAN_NAME = "طرح دمو"
DEV_ONLY_SLUGS = ("sample-cafe-dev", "real-cafe-dev")

DEMO_ADDONS = [
    ("گل‌آرایی میز", 120_000),
    ("شمع و دیزاین رمانتیک", 80_000),
    ("کیک کوچک تولد", 250_000),
    ("سینی مزه و پیش‌غذا", 195_000),
    ("چیدمان ویژه دورهمی", 150_000),
]

DEMO_SUBSCRIPTION_PLANS = [
    ("طرح پایه ماهانه", 30, 1_500_000),
    ("طرح حرفه‌ای سه‌ماهه", 90, 3_900_000),
    ("طرح سالانه ویژه", 365, 12_000_000),
]

DEMO_REVIEWS = [
    (
        "09120008001",
        "میز ۱ (پنجره جلو)",
        14,
        5,
        (
            "فضای سالن اصلی با کاشی‌های فیروزه‌ای فوق‌العاده دلنشین بود. "
            "نور طبیعی کنار پنجره و انتخاب دقیق میز از روی تور ۳۶۰ درجه خیلی تجربه خوبی ساخت."
        ),
        "گل‌آرایی میز",
    ),
    (
        "09120008002",
        "میز ۶ (لانژ تراس)",
        10,
        5,
        "تراس روباز عصرها هوای عالی دارد و آلاچیق چوبی برای جمع چهار نفره کاملاً راحت بود. سرویس‌دهی سریع و منظم بود.",
        "شمع و دیزاین رمانتیک",
    ),
    (
        "09120008003",
        "میز ۱۲ (غرفه VIP)",
        7,
        5,
        (
            "برای جشن تولد غرفه VIP را رزرو کردیم؛ کیک و چیدمان میز دقیقاً سر ساعت آماده بود "
            "و فضای نیمه‌خصوصی آرامش خیلی خوبی داشت."
        ),
        "کیک کوچک تولد",
    ),
    (
        "09120008004",
        "میز ۳ (وسط سالن)",
        5,
        4,
        "دکوراسیون سنتی و مدرن ترکیب خیلی جذابی دارد. میز وسط سالن فضای دنجی دارد و برخورد پرسنل بسیار محترمانه بود.",
        None,
    ),
    (
        "09120008005",
        "میز ۱۰ (میز مرکزی)",
        3,
        5,
        "سالن عصرانه برای قرار کاری و شام آرام عالی بود. عکس ۳۶۰ درجه کاملاً با واقعیت سالن مطابقت داشت.",
        "سینی مزه و پیش‌غذا",
    ),
]


class Command(BaseCommand):
    help = "Remove dev test cafes and seed a complete demo cafe ('firoozeh-cafe') with addons and reviews."

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Remove the demo cafe ('firoozeh-cafe') and dev test cafes.",
        )

    def handle(self, *args, **options):
        dev_deleted, _ = Venue.objects.filter(slug__in=DEV_ONLY_SLUGS).delete()
        if dev_deleted:
            self.stdout.write(f"Removed dev test venues (rows removed: {dev_deleted}).")

        if options["clear"]:
            venue = Venue.objects.filter(slug=DEMO_VENUE_SLUG).first()
            venue_id = venue.id if venue else None
            deleted, _ = Venue.objects.filter(slug=DEMO_VENUE_SLUG).delete()
            if venue_id:
                invalidate_venue_cache(venue_id, DEMO_VENUE_SLUG)
            self.stdout.write(self.style.SUCCESS(f"Cleared '{DEMO_VENUE_SLUG}' (rows removed: {deleted})."))
            return

        for spec in SPACE_SPECS:
            image_path = Path(settings.BASE_DIR) / spec["image_rel_path"]
            if not image_path.is_file():
                raise CommandError(f"Missing panorama source image at {image_path}")

        User = get_user_model()
        with transaction.atomic():
            owner, _ = User.objects.get_or_create(
                phone=DEMO_OWNER_PHONE,
                defaults={"role": UserRole.VENUE_OWNER, "is_active": True},
            )
            if owner.role != UserRole.VENUE_OWNER:
                owner.role = UserRole.VENUE_OWNER
                owner.save(update_fields=["role"])

            admin, _ = User.objects.get_or_create(
                phone=DEMO_ADMIN_PHONE,
                defaults={"role": UserRole.ADMIN, "is_staff": True, "is_superuser": True, "is_active": True},
            )

            venue, created = Venue.objects.get_or_create(
                slug=DEMO_VENUE_SLUG,
                defaults={
                    "owner": owner,
                    "name": DEMO_VENUE_NAME,
                    "city": DEMO_VENUE_CITY,
                    "venue_type": VenueType.CAFE,
                    "address": DEMO_VENUE_ADDRESS,
                    "description": DEMO_VENUE_DESCRIPTION,
                    "is_approved": True,
                    "review_status": VenueReviewStatus.APPROVED,
                },
            )
            if not created:
                venue.owner = owner
                venue.name = DEMO_VENUE_NAME
                venue.city = DEMO_VENUE_CITY
                venue.venue_type = VenueType.CAFE
                venue.address = DEMO_VENUE_ADDRESS
                venue.description = DEMO_VENUE_DESCRIPTION
                venue.is_approved = True
                venue.review_status = VenueReviewStatus.APPROVED
                venue.save(
                    update_fields=[
                        "owner",
                        "name",
                        "city",
                        "venue_type",
                        "address",
                        "description",
                        "is_approved",
                        "review_status",
                        "updated_at",
                    ]
                )

            plan, _ = SubscriptionPlan.objects.get_or_create(
                name=DEMO_PLAN_NAME,
                defaults={"duration_days": 365, "price_toman": 0, "is_active": False},
            )
            for plan_name, duration_days, price_toman in DEMO_SUBSCRIPTION_PLANS:
                SubscriptionPlan.objects.get_or_create(
                    name=plan_name,
                    defaults={"duration_days": duration_days, "price_toman": price_toman, "is_active": True},
                )
            if not venue.has_active_subscription():
                activate_subscription(
                    venue,
                    plan=plan,
                    activated_by=admin,
                    note="Demo cafe seed",
                    allow_inactive_plan=True,
                )

            spaces_with_specs: list[tuple[Space, dict]] = []
            for spec in SPACE_SPECS:
                space, _ = Space.objects.get_or_create(
                    venue=venue,
                    name=spec["name"],
                    defaults={"display_order": spec["display_order"], "is_active": True},
                )
                spaces_with_specs.append((space, spec))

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

            addons_by_title: dict[str, DesignAddon] = {}
            for title, fee in DEMO_ADDONS:
                addon, _ = DesignAddon.objects.update_or_create(
                    venue=venue,
                    title=title,
                    defaults={
                        "fee": fee,
                        "is_active": True,
                    },
                )
                addons_by_title[title] = addon

            # Seed realistic completed bookings + reviews (idempotent per customer+table)
            now_utc = datetime.now(UTC)
            for cust_phone, table_number, days_ago, rating, comment_text, addon_title in DEMO_REVIEWS:
                customer, _ = User.objects.get_or_create(
                    phone=cust_phone,
                    defaults={"role": UserRole.CUSTOMER, "is_active": True},
                )
                pin = TablePin.objects.filter(venue=venue, table_number=table_number).first()
                if pin is None:
                    continue
                start_at = (now_utc - timedelta(days=days_ago)).replace(
                    hour=14, minute=0, second=0, microsecond=0
                )
                end_at = start_at + timedelta(minutes=90)
                addon = addons_by_title.get(addon_title) if addon_title else None
                in_person = addon.fee if addon else 0

                booking, _ = Booking.objects.get_or_create(
                    venue=venue,
                    table_pin=pin,
                    customer=customer,
                    start_at=start_at,
                    defaults={
                        "end_at": end_at,
                        "slot_date": start_at.date(),
                        "slot_start_time": time(17, 30),
                        "status": BookingStatus.COMPLETED,
                        "amount_online_toman": pin.reservation_fee_toman,
                        "amount_in_person_toman": in_person,
                    },
                )
                if addon and not booking.addons.exists():
                    BookingAddon.objects.create(
                        booking=booking,
                        design_addon=addon,
                        price_snapshot_toman=addon.fee,
                    )
                Review.objects.get_or_create(
                    booking=booking,
                    defaults={
                        "rating": rating,
                        "text": comment_text,
                        "is_visible": True,
                    },
                )

        invalidate_venue_cache(venue.id, venue.slug)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded demo venue '{venue.name}' (id={venue.id}, slug={venue.slug}), "
                f"spaces=[{', '.join(seeded_summary)}], "
                f"hours={venue.operating_hours.count()}, "
                f"addons={venue.design_addons.filter(is_active=True).count()}, "
                f"reviews={Review.objects.filter(booking__venue=venue, is_visible=True).count()}"
            )
        )
