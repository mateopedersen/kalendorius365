# frozen_string_literal: true

module Kalendorius
  module CalendarViews
    # The order of equal-start events otherwise depends on the platform's sort.
    def by_event_date(records)
      records.sort_by { |event| [event.fetch('start'), event.fetch('end'), event.fetch('slug')] }
    end

    # Read the same verified source as the exported JSON. Avoid a second request
    # to enable date controls, even when the visitor navigates rapidly.
    def inline_calendar_data(calendar, phase)
      payload = { calendar: calendar }
      if phase == 'shift'
        rules = File.expand_path('../../data/lt/work-rest-rules.json', __dir__)
        payload[:rest] = JSON.parse(File.read(rules))
      end
      JSON.generate(payload).gsub('<') { '\u003c' }
    end
  end
end

Liquid::Template.register_filter(Kalendorius::CalendarViews)
