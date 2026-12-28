"""Management command to seed realistic demo data for staging/demo environments.

Clears any leftover dev seed venues ('sample-cafe-dev', 'real-cafe-dev') and seeds:
- Primary approved/subscribed cafe ('firoozeh-cafe' / 'کافه فیروزه' in Tehran):
  3 spaces, 12 table pins, 4K 360-degree panoramas (explicitly published as active),
  operating hours, 5 design add-ons with generated WebP thumbnails, 5 idempotent
  completed bookings with customer first_name, reviews, PaymentTransaction records,
  SubscriptionPayment record, wallet ledger entries, and 1 upcoming CONFIRMED booking
  (for live BR-13 customer_phone visibility in the owner panel).
- Second approved/subscribed restaurant ('narenj-restaurant' / 'رستوران نارنج' in Isfahan)
  for testing city/type filters.
- One pending-review cafe ('sadaf-cafe-pending' / 'کافه صدف' in Shiraz) for testing
  the admin approval/rejection queue.

Note: Venue has no phone field by design (owner_phone is never exposed publicly);
BR-13 governs customer phone visibility on CONFIRMED bookings in the owner dashboard.
"""
from __future__ import annotations

import io
from datetime import UTC, datetime, time, timedelta
from pathlib import Path

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from PIL import Image, ImageDraw

from apps.accounts.models import UserRole
from apps.billing.models import PaymentStatus, PaymentTransaction, SubscriptionPayment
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
from apps.wallets.services import credit_wallet, debit_wallet, get_or_create_wallet_for_user

DEMO_VENUE_SLUG = "firoozeh-cafe"
DEMO_VENUE_NAME = "کافه فیروزه"
DEMO_VENUE_CITY = "تهران"
DEMO_VENUE_ADDRESS = "خیابان کریم‌خان زند، پلاک ۴۸"
DEMO_VENUE_DESCRIPTION = (
    "کافه و رستوران فیروزه با سالن اصلی کاشی فیروزه‌ای، تراس روباز سرسبز و سالن VIP — "
    "رزرو آنلاین میز با تور سه‌بعدی ۳۶۰ درجه"
)

SECOND_VENUE_SLUG = "narenj-restaurant"
SECOND_VENUE_NAME = "رستوران نارنج"
SECOND_VENUE_CITY = "اصفهان"
SECOND_VENUE_ADDRESS = "خیابان چهارباغ عباسی، کوچه نارنج، پلاک ۱۲"
SECOND_VENUE_DESCRIPTION = (
    "رستوران سنتی و مدرن نارنج در قلب اصفهان با سالن اصلی نورپردازی‌شده و "
    "رزرو آنلاین میز با نمای ۳۶۰ درجه"
)

PENDING_VENUE_SLUG = "sadaf-cafe-pending"
PENDING_VENUE_NAME = "کافه صدف (در انتظار تأیید)"
PENDING_VENUE_CITY = "شیراز"
PENDING_VENUE_ADDRESS = "بلوار زند، نزدیک ارگ کریم‌خان، پلاک ۱۹"
PENDING_VENUE_DESCRIPTION = "کافه تازه ثبت‌شده جهت بررسی و آزمایش صف تأیید مدیران."

DEMO_OWNER_PHONE = "09134795026"
DEMO_ADMIN_PHONE = "09387995150"
DEMO_PLAN_NAME = "طرح دمو"
DEV_ONLY_SLUGS = ("sample-cafe-dev", "real-cafe-dev")
ALL_DEMO_SLUGS = (DEMO_VENUE_SLUG, SECOND_VENUE_SLUG, PENDING_VENUE_SLUG)

DEMO_ADDONS = [
    ("گل‌آرایی میز", 120_000, (218, 240, 232), (34, 139, 102)),
    ("شمع و دیزاین رمانتیک", 80_000, (254, 234, 214), (204, 102, 42)),
    ("کیک کوچک تولد", 250_000, (252, 228, 236), (190, 62, 110)),
    ("سینی مزه و پیش‌غذا", 195_000, (246, 238, 212), (168, 122, 32)),
    ("چیدمان ویژه دورهمی", 150_000, (226, 234, 250), (54, 98, 180)),
]

SECOND_VENUE_ADDONS = [
    ("گل‌آرایی میز مهمان", 140_000, (220, 244, 230), (36, 128, 88)),
    ("سرو چای و دسر سنتی", 110_000, (250, 236, 210), (176, 106, 28)),
]

DEMO_SUBSCRIPTION_PLANS = [
    ("طرح پایه ماهانه", 30, 1_500_000),
    ("طرح حرفه‌ای سه‌ماهه", 90, 3_900_000),
    ("طرح سالانه ویژه", 365, 12_000_000),
]

DEMO_REVIEWS = [
    (
        "09120008001",
        "سارا",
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
        "امیر",
        "میز ۶ (لانژ تراس)",
        10,
        5,
        "تراس روباز عصرها هوای عالی دارد و آلاچیق چوبی برای جمع چهار نفره کاملاً راحت بود. سرویس‌دهی سریع و منظم بود.",
        "شمع و دیزاین رمانتیک",
    ),
    (
        "09120008003",
        "نگار",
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
        "رضا",
        "میز ۳ (وسط سالن)",
        5,
        4,
        "دکوراسیون سنتی و مدرن ترکیب خیلی جذابی دارد. میز وسط سالن فضای دنجی دارد و برخورد پرسنل بسیار محترمانه بود.",
        None,
    ),
    (
        "09120008005",
        "مریم",
        "میز ۱۰ (میز مرکزی)",
        3,
        5,
        "سالن عصرانه برای قرار کاری و شام آرام عالی بود. عکس ۳۶۰ درجه کاملاً با واقعیت سالن مطابقت داشت.",
        "سینی مزه و پیش‌غذا",
    ),
]


def _build_addon_thumbnail_webp(
    bg_rgb: tuple[int, int, int],
    accent_rgb: tuple[int, int, int],
    label: str,
) -> bytes:
    """Generate a clean 400x300 WebP placeholder thumbnail for a demo DesignAddon."""
    img = Image.new("RGB", (400, 300), color=bg_rgb)
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle([(20, 20), (380, 280)], radius=24, outline=accent_rgb, width=6)
    draw.ellipse([(140, 60), (260, 180)], fill=accent_rgb)
    draw.ellipse([(166, 86), (234, 154)], fill=bg_rgb)
    draw.rectangle([(90, 205), (310, 245)], fill=accent_rgb)
    draw.text((125, 219), label, fill=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, format="WEBP", quality=80)
    return buf.getvalue()


def _delete_venues_safely(slugs: tuple[str, ...]) -> int:
    """Remove venues and any PROTECT-linked billing/booking rows cleanly."""
    venues = list(Venue.objects.filter(slug__in=slugs))
    if not venues:
        return 0
    venue_ids = [v.id for v in venues]
    venue_slugs = [v.slug for v in venues]
    PaymentTransaction.objects.filter(booking__venue_id__in=venue_ids).delete()
    SubscriptionPayment.objects.filter(venue_id__in=venue_ids).delete()
    Booking.objects.filter(venue_id__in=venue_ids).delete()
    deleted, _ = Venue.objects.filter(id__in=venue_ids).delete()
    for v_id, v_slug in zip(venue_ids, venue_slugs, strict=True):
        invalidate_venue_cache(v_id, v_slug)
    return deleted


def _ensure_space_with_panorama(owner, space: Space, image_path: Path):
    """Ensure space has a READY 4K panorama explicitly published as active_panorama."""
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

    return pano


class Command(BaseCommand):
    help = "Remove dev test cafes and seed complete demo data (venues, panoramas, reviews, payments, wallets)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear",
            action="store_true",
            help=(
                "Remove all demo venues ('firoozeh-cafe', 'narenj-restaurant', "
                "'sadaf-cafe-pending') and dev test cafes."
            ),
        )

    def handle(self, *args, **options):
        dev_deleted = _delete_venues_safely(DEV_ONLY_SLUGS)
        if dev_deleted:
            self.stdout.write(f"Removed dev test venues (rows removed: {dev_deleted}).")

        if options["clear"]:
            deleted = _delete_venues_safely(ALL_DEMO_SLUGS)
            self.stdout.write(
                self.style.SUCCESS(f"Cleared demo venues {ALL_DEMO_SLUGS} (rows removed: {deleted}).")
            )
            return

        for spec in SPACE_SPECS:
            image_path = Path(settings.BASE_DIR) / spec["image_rel_path"]
            if not image_path.is_file():
                raise CommandError(f"Missing panorama source image at {image_path}")

        User = get_user_model()
        now_utc = datetime.now(UTC)

        with transaction.atomic():
            owner, _ = User.objects.get_or_create(
                phone=DEMO_OWNER_PHONE,
                defaults={"role": UserRole.VENUE_OWNER, "is_active": True, "first_name": "مالک دمو"},
            )
            if owner.role != UserRole.VENUE_OWNER:
                owner.role = UserRole.VENUE_OWNER
                owner.save(update_fields=["role"])

            admin, _ = User.objects.get_or_create(
                phone=DEMO_ADMIN_PHONE,
                defaults={
                    "role": UserRole.ADMIN,
                    "is_staff": True,
                    "is_superuser": True,
                    "is_active": True,
                    "first_name": "مدیر سیستم",
                },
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

            second_venue, _ = Venue.objects.update_or_create(
                slug=SECOND_VENUE_SLUG,
                defaults={
                    "owner": owner,
                    "name": SECOND_VENUE_NAME,
                    "city": SECOND_VENUE_CITY,
                    "venue_type": VenueType.RESTAURANT,
                    "address": SECOND_VENUE_ADDRESS,
                    "description": SECOND_VENUE_DESCRIPTION,
                    "is_approved": True,
                    "review_status": VenueReviewStatus.APPROVED,
                },
            )

            pending_venue, _ = Venue.objects.update_or_create(
                slug=PENDING_VENUE_SLUG,
                defaults={
                    "owner": owner,
                    "name": PENDING_VENUE_NAME,
                    "city": PENDING_VENUE_CITY,
                    "venue_type": VenueType.CAFE,
                    "address": PENDING_VENUE_ADDRESS,
                    "description": PENDING_VENUE_DESCRIPTION,
                    "is_approved": False,
                    "review_status": VenueReviewStatus.PENDING_REVIEW,
                    "submitted_for_review_at": now_utc,
                },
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
            for target_venue in (venue, second_venue):
                if not target_venue.has_active_subscription():
                    activate_subscription(
                        target_venue,
                        plan=plan,
                        activated_by=admin,
                        note="Demo venue seed",
                        allow_inactive_plan=True,
                    )

            active_demo_sub = (
                venue.venue_subscriptions.filter(expires_at__gt=now_utc)
                .order_by("-starts_at")
                .first()
            )
            if active_demo_sub is not None:
                SubscriptionPayment.objects.get_or_create(
                    idempotency_key="demo-cafe-sub-pay-1",
                    defaults={
                        "venue": venue,
                        "plan": active_demo_sub.plan,
                        "owner": owner,
                        "venue_subscription": active_demo_sub,
                        "amount_toman": active_demo_sub.plan.price_toman,
                        "currency": "TOMAN",
                        "status": PaymentStatus.SUCCESS,
                        "provider_name": "sandbox",
                        "provider_reference": "DEMO-SUB-0001",
                        "tracking_code": "TRK-SUB-0001",
                        "card_pan_masked": "603799******0001",
                        "verified_at": active_demo_sub.starts_at,
                    },
                )

            spaces_with_specs: list[tuple[Space, dict]] = []
            for spec in SPACE_SPECS:
                space, _ = Space.objects.get_or_create(
                    venue=venue,
                    name=spec["name"],
                    defaults={"display_order": spec["display_order"], "is_active": True},
                )
                spaces_with_specs.append((space, spec))

            second_space, _ = Space.objects.get_or_create(
                venue=second_venue,
                name="سالن اصلی نارنج",
                defaults={"display_order": 1, "is_active": True},
            )
            Space.objects.get_or_create(
                venue=pending_venue,
                name="سالن کافه صدف",
                defaults={"display_order": 1, "is_active": True},
            )

        seeded_summary: list[str] = []
        for space, spec in spaces_with_specs:
            image_path = Path(settings.BASE_DIR) / spec["image_rel_path"]
            pano = _ensure_space_with_panorama(owner, space, image_path)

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

        second_pano = _ensure_space_with_panorama(
            owner,
            second_space,
            Path(settings.BASE_DIR) / "dev_assets" / "restaurant-panorama-360.jpg",
        )
        for table_number, capacity, pitch, yaw, fee in (
            ("میز ۱ (نارنج)", 4, -20.0, -4.0, 145_000),
            ("میز ۲ (غرفه اصفهان)", 6, -20.0, 112.0, 220_000),
        ):
            existing_pin = TablePin.objects.filter(venue=second_venue, table_number=table_number).first()
            if existing_pin is None:
                create_table_pin_for_space(
                    owner,
                    second_space.id,
                    TablePinCreateIn(
                        table_number=table_number,
                        capacity=capacity,
                        pitch=pitch,
                        yaw=yaw,
                        panorama_image_id=second_pano.id,
                        description="میز نمونه رستوران نارنج اصفهان",
                        reservation_fee_toman=fee,
                        is_smoking=False,
                        is_active=True,
                    ),
                )

        with transaction.atomic():
            for weekday in OperatingHours.Weekday.values:
                OperatingHours.objects.update_or_create(
                    venue=venue,
                    weekday=weekday,
                    defaults={"open_time": time(9, 0), "close_time": time(23, 0)},
                )
                OperatingHours.objects.update_or_create(
                    venue=second_venue,
                    weekday=weekday,
                    defaults={"open_time": time(12, 0), "close_time": time(23, 30)},
                )
                OperatingHours.objects.update_or_create(
                    venue=pending_venue,
                    weekday=weekday,
                    defaults={"open_time": time(10, 0), "close_time": time(22, 0)},
                )

            addons_by_title: dict[str, DesignAddon] = {}
            for idx, (title, fee, bg_rgb, accent_rgb) in enumerate(DEMO_ADDONS, start=1):
                addon, _ = DesignAddon.objects.update_or_create(
                    venue=venue,
                    title=title,
                    defaults={"fee": fee, "is_active": True},
                )
                if not addon.image:
                    thumb = _build_addon_thumbnail_webp(bg_rgb, accent_rgb, f"MIZBAN ADDON {idx}")
                    addon.image.save(f"demo_addon_{idx}.webp", ContentFile(thumb), save=True)
                addons_by_title[title] = addon

            for idx, (title, fee, bg_rgb, accent_rgb) in enumerate(SECOND_VENUE_ADDONS, start=1):
                addon, _ = DesignAddon.objects.update_or_create(
                    venue=second_venue,
                    title=title,
                    defaults={"fee": fee, "is_active": True},
                )
                if not addon.image:
                    thumb = _build_addon_thumbnail_webp(bg_rgb, accent_rgb, f"NARENJ ADDON {idx}")
                    addon.image.save(f"narenj_addon_{idx}.webp", ContentFile(thumb), save=True)

            # Seed idempotent COMPLETED bookings, reviews, payment transactions, and wallet entries
            for idx, (cust_phone, first_name, table_number, days_ago, rating, comment_text, addon_title) in enumerate(
                DEMO_REVIEWS,
                start=1,
            ):
                customer, _ = User.objects.get_or_create(
                    phone=cust_phone,
                    defaults={"role": UserRole.CUSTOMER, "is_active": True, "first_name": first_name},
                )
                if not customer.first_name:
                    customer.first_name = first_name
                    customer.save(update_fields=["first_name"])

                pin = TablePin.objects.filter(venue=venue, table_number=table_number).first()
                if pin is None:
                    continue

                # Lookup by (venue, table_pin, customer, COMPLETED) so reruns on different days never duplicate
                booking = (
                    Booking.objects.filter(
                        venue=venue,
                        table_pin=pin,
                        customer=customer,
                        status=BookingStatus.COMPLETED,
                    )
                    .order_by("id")
                    .first()
                )
                if booking is None:
                    start_at = (now_utc - timedelta(days=days_ago)).replace(
                        hour=14, minute=0, second=0, microsecond=0
                    )
                    end_at = start_at + timedelta(minutes=90)
                    addon = addons_by_title.get(addon_title) if addon_title else None
                    in_person = addon.fee if addon else 0

                    booking = Booking.objects.create(
                        venue=venue,
                        table_pin=pin,
                        customer=customer,
                        start_at=start_at,
                        end_at=end_at,
                        slot_date=start_at.date(),
                        slot_start_time=time(17, 30),
                        status=BookingStatus.COMPLETED,
                        amount_online_toman=pin.reservation_fee_toman,
                        amount_in_person_toman=in_person,
                    )
                    if addon:
                        BookingAddon.objects.create(
                            booking=booking,
                            design_addon=addon,
                            price_snapshot_toman=addon.fee,
                        )

                payment, _ = PaymentTransaction.objects.get_or_create(
                    idempotency_key=f"demo-cafe-pay-{idx}",
                    defaults={
                        "booking": booking,
                        "customer": customer,
                        "amount_toman": booking.amount_online_toman,
                        "currency": "TOMAN",
                        "status": PaymentStatus.SUCCESS,
                        "provider_name": "sandbox",
                        "provider_reference": f"DEMO-PAY-{idx:04d}",
                        "tracking_code": f"TRK-DEMO-{idx:04d}",
                        "card_pan_masked": "603799******1234",
                        "verified_at": booking.start_at,
                    },
                )

                Review.objects.get_or_create(
                    booking=booking,
                    defaults={
                        "rating": rating,
                        "text": comment_text,
                        "is_visible": True,
                    },
                )

                if idx == 1:
                    wallet = get_or_create_wallet_for_user(customer)
                    credit_wallet(
                        wallet,
                        150_000,
                        reason="اعتبار بازپرداخت رزرو لغوشده (داده دمو)",
                        idempotency_key="demo-wallet-credit-1",
                        booking=booking,
                        payment_transaction=payment,
                    )
                    debit_wallet(
                        wallet,
                        40_000,
                        reason="استفاده از اعتبار کیف پول برای رزرو دمو",
                        idempotency_key="demo-wallet-debit-1",
                        booking=booking,
                    )
                elif idx == 2:
                    wallet = get_or_create_wallet_for_user(customer)
                    credit_wallet(
                        wallet,
                        85_000,
                        reason="بازگشت وجه لغو رزرو (داده دمو)",
                        idempotency_key="demo-wallet-credit-2",
                        booking=booking,
                        payment_transaction=payment,
                    )

            # One upcoming CONFIRMED booking for live BR-13 customer_phone visibility in owner dashboard
            confirmed_customer, _ = User.objects.get_or_create(
                phone="09120008006",
                defaults={"role": UserRole.CUSTOMER, "is_active": True, "first_name": "کاوه"},
            )
            if not confirmed_customer.first_name:
                confirmed_customer.first_name = "کاوه"
                confirmed_customer.save(update_fields=["first_name"])
            upcoming_pin = TablePin.objects.filter(venue=venue, table_number="میز ۲ (پنجره وسط)").first()
            if upcoming_pin is not None and not Booking.objects.filter(
                venue=venue,
                customer=confirmed_customer,
                status=BookingStatus.CONFIRMED,
            ).exists():
                future_start = (now_utc + timedelta(days=3)).replace(
                    hour=16, minute=30, second=0, microsecond=0
                )
                upcoming_booking = Booking.objects.create(
                    venue=venue,
                    table_pin=upcoming_pin,
                    customer=confirmed_customer,
                    start_at=future_start,
                    end_at=future_start + timedelta(minutes=90),
                    slot_date=future_start.date(),
                    slot_start_time=time(20, 0),
                    status=BookingStatus.CONFIRMED,
                    amount_online_toman=upcoming_pin.reservation_fee_toman,
                    amount_in_person_toman=0,
                )
                PaymentTransaction.objects.get_or_create(
                    idempotency_key="demo-cafe-pay-upcoming-1",
                    defaults={
                        "booking": upcoming_booking,
                        "customer": confirmed_customer,
                        "amount_toman": upcoming_booking.amount_online_toman,
                        "currency": "TOMAN",
                        "status": PaymentStatus.SUCCESS,
                        "provider_name": "sandbox",
                        "provider_reference": "DEMO-PAY-UPCOMING-0001",
                        "tracking_code": "TRK-DEMO-UP-0001",
                        "card_pan_masked": "603799******5678",
                        "verified_at": now_utc,
                    },
                )

        invalidate_venue_cache(venue.id, venue.slug)
        invalidate_venue_cache(second_venue.id, second_venue.slug)
        invalidate_venue_cache(pending_venue.id, pending_venue.slug)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeded demo venues: '{venue.name}' (id={venue.id}, spaces=[{', '.join(seeded_summary)}], "
                f"hours={venue.operating_hours.count()}, "
                f"addons={venue.design_addons.filter(is_active=True).count()}, "
                f"reviews={Review.objects.filter(booking__venue=venue, is_visible=True).count()}, "
                f"payments={PaymentTransaction.objects.filter(booking__venue=venue).count()}), "
                f"'{second_venue.name}' (id={second_venue.id}, city={second_venue.city}), "
                f"'{pending_venue.name}' (id={pending_venue.id}, status={pending_venue.review_status})"
            )
        )
