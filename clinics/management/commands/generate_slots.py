from django.core.management.base import BaseCommand

from clinics.services import generate_slots


class Command(BaseCommand):
    help = "Generate appointment slots from weekly schedules."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=30)

    def handle(self, *args, **opts):
        created = generate_slots(days=opts["days"])
        self.stdout.write(self.style.SUCCESS(f"Created {created} new slots"))