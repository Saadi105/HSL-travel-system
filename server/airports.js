// Common airport codes -> city names, used to print "Islamabad (ISB)" on the PDF.
// Unknown codes simply print as the code on its own, so nothing breaks if a code is missing.
module.exports = {
  ISB: 'Islamabad', KHI: 'Karachi', LHE: 'Lahore', PEW: 'Peshawar', MUX: 'Multan', SKT: 'Sialkot',
  UET: 'Quetta', LYP: 'Faisalabad', GWD: 'Gwadar',
  JED: 'Jeddah', MED: 'Madinah', RUH: 'Riyadh', DMM: 'Dammam', TIF: 'Taif', AHB: 'Abha',
  DXB: 'Dubai', AUH: 'Abu Dhabi', SHJ: 'Sharjah', DOH: 'Doha', KWI: 'Kuwait', BAH: 'Bahrain', MCT: 'Muscat',
  IST: 'Istanbul', LHR: 'London', MAN: 'Manchester', BHX: 'Birmingham', JFK: 'New York', YYZ: 'Toronto',
  BKK: 'Bangkok', KUL: 'Kuala Lumpur', SIN: 'Singapore', CMB: 'Colombo', DAC: 'Dhaka', CAI: 'Cairo',
};
