# frozen_string_literal: true

require 'date'

# The notes are tied to *both* a real planning date and an existing A3 template.
# A changed edition must never quietly fall through to a different year or layout.
module PrintGuides
  Note = Data.define(:date, :design, :lead, :question, :answer)
  MONTHLY = {
    '01' => 'Prie pažymėtų švenčių apačioje rasite jų pavadinimus.',
    '02' => 'Po datomis palikta vietos pastaboms. Savaitės dienas žymi apskritimai.',
    '03' => 'Stambūs juodi skaičiai geltoname fone gerai matyti iš toliau.',
    '04' => 'Žalia juosta kairėje, šeštadieniai ir sekmadieniai išskirti fone.',
    '05' => 'Peizažas viršuje, nedidelis datų tinklelis apačioje.',
    '06' => 'Dešinėje esančiose eilutėse surašykite darbus be konkrečios datos.',
    '07' => 'Pastelinės spalvos padeda atskirti darbo savaitę nuo savaitgalio.',
    '08' => 'Kairėje prie kiekvienos savaitės nurodyta, kurias dienas ji apima.',
    '09' => 'Atviruko apačioje galite įrašyti adresą ar trumpą palinkėjimą.',
    '10' => 'Kairėje telpa dienos iki ketvirtadienio, dešinėje – penktadienis ir savaitgalis.'
  }.freeze
  ANNUAL = {
    '01' => 'Po dideliu metų skaičiumi mėnesiai išdėstyti po tris eilėje.',
    '02' => 'Augalų motyvai juosia tris eiles po keturis mėnesius.',
    '03' => 'Pajūrio vaizdas kairėje, visų metų datos dešinėje.',
    '04' => 'Dvylika arkų atskiria mėnesius. Kiekvieną galima žymėti atskirai.',
    '05' => 'Aukso spalvos detalės išsiskiria tamsiame fone. Rinkitės spalvotą spaudą.',
    '06' => 'Kiekvienas ketvirtis turi savo spalvą ir tris gretimus mėnesius.',
    '07' => 'Bordo spalvos antraštės atskiria keturis mėnesius kiekvienoje eilėje.',
    '08' => 'Mėlynos ir oranžinės figūros įrėmina tris mėnesių eiles.',
    '09' => 'Lietuviškais raštais puoštam kraštui palikite vietos spausdintuvo paraštėse.',
    '10' => 'Tamsiai mėlynas lapas su plonomis linijomis. Rėmindami neuždenkite kraštų.'
  }.freeze

  def self.caption(item)
    if item.fetch('kind') == 'monthly'
      return 'Šį mėnesį įstatyme numatytų šventinių dienų nėra.' if item['holidayInformation'] && item.fetch('markedHolidayCount').zero?

      MONTHLY.fetch(item.fetch('design'))
    else
      ANNUAL.fetch(item.fetch('design'))
    end
  end

  def self.load_notes(years, path = File.expand_path('../data/editorial/print-guides.psv', __dir__))
    notes = {}
    File.foreach(path, chomp: true) do |line|
      key, md, design, lead, question, answer, extra = line.split('|', -1)
      raise "Invalid print note: #{key}" if extra || [key, md, design, lead, question, answer].any? { |value| value.to_s.strip.empty? }

      year, month = key.split('-').map(&:to_i)
      date = Date.iso8601("#{year}-#{md}")
      unless date.year == year && (month.zero? || month == date.month) && key == format('%04d-%02d', year, month)
        raise "Wrong day for #{key}"
      end
      raise "Repeated print note for #{key}" if notes.key?([year, month])

      (month.zero? ? ANNUAL : MONTHLY).fetch(design)
      notes[[year, month]] = Note.new(date, design, lead, question, answer)
    end
    raise 'Missing or extra print notes' unless notes.keys.sort == years.sort.product((0..12).to_a)

    %i[lead question answer].each do |column|
      raise "Repeated print guide #{column}" unless notes.values.map(&column).uniq.size == notes.size
    end
    notes.freeze
  end
end
